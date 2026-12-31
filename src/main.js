import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import './style.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        const worker = registration.active;
        if (!worker) return;

        const loadedUrls = performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((url) => new URL(url).origin === location.origin);
        loadedUrls.push(location.href.split('#')[0]);
        worker.postMessage({ type: 'CACHE_URLS', urls: loadedUrls });
      })
      .catch((error) => {
        console.error('Unable to set up offline app caching.', error);
      });
  });
}

const markdownFiles = import.meta.glob('/**/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
});

const normalizePath = (path) =>
  decodeURIComponent(path)
    .replace(/^\/+/, '')
    .replace(/\\/g, '/');

const notes = Object.entries(markdownFiles)
  .map(([path, content]) => {
    const normalizedPath = normalizePath(path);
    const title =
      content.match(/^#\s+(.+)$/m)?.[1]?.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') ??
      normalizedPath.split('/').at(-2) ??
      'Notes';

    return { path: normalizedPath, content, title };
  })
  .sort((a, b) => {
    if (a.path === 'Readme.md') return -1;
    if (b.path === 'Readme.md') return 1;
    return a.path.localeCompare(b.path, undefined, { numeric: true });
  });

const notesByPath = new Map(notes.map((note) => [note.path, note]));
const app = document.querySelector('#app');

const savedTheme = localStorage.getItem('system-design-theme');
const initialTheme = savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('system-design-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content',
    theme === 'dark' ? '#171c1a' : '#f6f7f8',
  );

  const toggle = document.querySelector('#theme-toggle');
  if (toggle) {
    const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('title', label);
  }
}

setTheme(initialTheme);

if (notes.length === 0) {
  throw new Error('No Markdown notes were found in the repository.');
}

app.innerHTML = `
  <div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/Readme.md" aria-label="System Design Notes home">
        <span class="brand-mark">SD</span>
        <span class="brand-copy"><strong>System Design</strong><small>LECTURE NOTES</small></span>
      </a>
      <label class="search-box" for="chapter-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m16 16 4 4"></path></svg>
        <input id="chapter-search" type="search" placeholder="Find a chapter..." autocomplete="off" />
        <kbd>Ctrl K</kbd>
      </label>
      <div class="sidebar-label">YOUR LIBRARY <span>${notes.length}</span></div>
      <nav class="chapter-list" id="chapter-list" aria-label="Lecture chapters"></nav>
      <div class="sidebar-footer">
        <span class="status-dot"></span>
        <span>All notes in one place</span>
      </div>
    </aside>
    <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
    <main class="main-area">
      <header class="topbar">
        <button class="icon-button menu-button" id="menu-button" aria-label="Open chapter navigation">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"></path></svg>
        </button>
        <div class="breadcrumbs"><span>Library</span><span class="crumb-divider">/</span><strong id="current-crumb">Overview</strong></div>
        <div class="topbar-actions">
          <button class="icon-button theme-toggle" id="theme-toggle" type="button" aria-label="Switch color theme">
            <svg class="moon-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.1 14.2A8.5 8.5 0 0 1 9.8 3.9 8.5 8.5 0 1 0 20.1 14.2Z"></path></svg>
            <svg class="sun-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>
          </button>
          <a class="topbar-link" href="https://github.com/liquidslr/system-design-notes" target="_blank" rel="noreferrer">
            <span>Source notes</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"></path><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"></path></svg>
          </a>
        </div>
      </header>
      <div class="reading-layout">
        <article class="article" id="article"></article>
        <aside class="outline" aria-label="On this page">
          <div class="outline-title">ON THIS PAGE</div>
          <nav id="outline-list"></nav>
        </aside>
      </div>
      <footer class="article-footer" id="article-footer"></footer>
    </main>
  </div>
`;

const chapterList = document.querySelector('#chapter-list');
const article = document.querySelector('#article');
const outlineList = document.querySelector('#outline-list');
const search = document.querySelector('#chapter-search');
const sidebar = document.querySelector('#sidebar');
const backdrop = document.querySelector('#sidebar-backdrop');

function routeFor(path) {
  return `#/${encodeURI(path)}`;
}

function chapterNumber(path) {
  return path.match(/^(\d+)/)?.[1] ?? '';
}

function getNoteFromLocation() {
  const requestedPath = normalizePath(location.hash.replace(/^#\/?/, ''));
  return notesByPath.get(requestedPath) ?? notes[0];
}

function renderChapterList(activePath, filter = '') {
  const query = filter.trim().toLocaleLowerCase();
  const visibleNotes = notes.filter((note) => note.title.toLocaleLowerCase().includes(query));

  chapterList.innerHTML = visibleNotes
    .map((note) => {
      const number = chapterNumber(note.path);
      const label = note.path === 'Readme.md' ? 'Overview' : note.title.replace(/^Chapter\s+\d+:\s*/i, '');
      return `
        <a class="chapter-link${note.path === activePath ? ' active' : ''}" href="${routeFor(note.path)}">
          <span class="chapter-number">${number || '⌂'}</span>
          <span class="chapter-name">${escapeHtml(label)}</span>
        </a>
      `;
    })
    .join('');
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function absoluteLocalPath(currentPath, target) {
  const cleanTarget = decodeURIComponent(target.split(/[?#]/, 1)[0]);
  const parts = `${currentPath.split('/').slice(0, -1).join('/')}/${cleanTarget}`
    .split('/')
    .filter(Boolean);
  const resolved = [];

  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }

  return resolved.join('/');
}

function renderMarkdown(note) {
  const renderer = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true,
  });
  const defaultLink = renderer.renderer.rules.link_open ?? ((tokens, index, options, env, self) =>
    self.renderToken(tokens, index, options));
  const defaultImage = renderer.renderer.rules.image ?? ((tokens, index, options, env, self) =>
    self.renderToken(tokens, index, options));

  renderer.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const token = tokens[index];
    const href = token.attrGet('href');
    if (href && !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(href)) {
      const localPath = absoluteLocalPath(note.path, href);
      const target = notesByPath.has(localPath)
        ? localPath
        : notesByPath.has(`${localPath.replace(/\/+$/, '')}/Readme.md`)
          ? `${localPath.replace(/\/+$/, '')}/Readme.md`
          : null;
      if (target) token.attrSet('href', routeFor(target));
    } else if (href && /^https?:/i.test(href)) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noreferrer');
    }

    return defaultLink(tokens, index, options, env, self);
  };

  renderer.renderer.rules.image = (tokens, index, options, env, self) => {
    const token = tokens[index];
    const source = token.attrGet('src');
    if (source && !/^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(source)) {
      token.attrSet('src', `/${encodeURI(absoluteLocalPath(note.path, source))}`);
    }
    token.attrSet('loading', 'lazy');
    return defaultImage(tokens, index, options, env, self);
  };

  renderer.renderer.rules.html_block = (tokens, index) => {
    const source = tokens[index].content.replace(
      /(src\s*=\s*)(["'])(?![a-z][a-z\d+.-]*:|\/\/|\/|#)([^"']+)\2/gi,
      (_match, attribute, quote, sourcePath) =>
        `${attribute}${quote}/${encodeURI(absoluteLocalPath(note.path, sourcePath))}${quote}`,
    );
    return source;
  };

  renderer.renderer.rules.html_inline = renderer.renderer.rules.html_block;

  return DOMPurify.sanitize(renderer.render(note.content), {
    ADD_ATTR: ['target'],
  });
}

function renderOutline() {
  const headings = [...article.querySelectorAll('h2, h3')];
  outlineList.innerHTML = headings
    .map((heading, index) => {
      if (!heading.id) heading.id = `section-${index + 1}`;
      return `<a class="outline-link${heading.tagName === 'H3' ? ' nested' : ''}" href="#${heading.id}">${escapeHtml(heading.textContent)}</a>`;
    })
    .join('');

  outlineList.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      document.getElementById(decodeURIComponent(link.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth' });
    });
  });
}

function render() {
  const note = getNoteFromLocation();
  const index = notes.indexOf(note);
  const heading = note.title.replace(/^Chapter\s+\d+:\s*/i, '');

  renderChapterList(note.path, search.value);
  document.querySelector('#current-crumb').textContent =
    note.path === 'Readme.md' ? 'Overview' : heading;
  article.innerHTML = renderMarkdown(note);
  article.classList.toggle('overview-article', note.path === 'Readme.md');
  renderOutline();

  const previous = notes[index - 1];
  const next = notes[index + 1];
  document.querySelector('#article-footer').innerHTML = `
    ${previous ? `<a class="page-nav previous" href="${routeFor(previous.path)}"><span>← PREVIOUS</span><strong>${escapeHtml(previous.title)}</strong></a>` : '<span></span>'}
    ${next ? `<a class="page-nav next" href="${routeFor(next.path)}"><span>NEXT →</span><strong>${escapeHtml(next.title)}</strong></a>` : ''}
  `;

  sidebar.classList.remove('open');
  backdrop.classList.remove('visible');
  window.scrollTo(0, 0);
}

search.addEventListener('input', () => renderChapterList(getNoteFromLocation().path, search.value));
window.addEventListener('hashchange', render);
document.querySelector('#theme-toggle').addEventListener('click', () => {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
setTheme(initialTheme);
document.querySelector('#menu-button').addEventListener('click', () => {
  sidebar.classList.add('open');
  backdrop.classList.add('visible');
});
backdrop.addEventListener('click', () => {
  sidebar.classList.remove('open');
  backdrop.classList.remove('visible');
});
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    search.focus();
  }
  if (event.key === 'Escape') search.blur();
});

if (!location.hash) history.replaceState(null, '', routeFor(notes[0].path));
render();
