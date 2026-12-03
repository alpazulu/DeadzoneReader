
const DEFAULT_FEEDS = [
  { id: 'gov', name: 'GOV.UK News', topic: 'UK Politics', url: 'https://www.gov.uk', active: true },
  { id: 'wiki', name: 'Wikinews', topic: 'Top Stories', url: 'https://wikinews.org', active: true },
  { id: 'nasa', name: 'NASA Tech & Space', topic: 'Tech News', url: 'https://nasa.gov', active: true }
];

let feeds = JSON.parse(localStorage.getItem('dz_feeds_v4')) || DEFAULT_FEEDS;
let editions = JSON.parse(localStorage.getItem('dz_editions')) || {};
let currentEditionKey = Object.keys(editions).sort().pop() || null;
let showOnlyBookmarks = false;
let isPro = localStorage.getItem('dz_pro') === 'true';

if (new URLSearchParams(window.location.search).get('pro') === 'true') {
  isPro = true;
  localStorage.setItem('dz_pro', 'true');
}

function stripTags(html) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html || '';
  return (tmp.textContent || tmp.innerText || '').trim();
}

function extractImage(html, node) {
  const media = node.querySelector('enclosure[url], content[url], thumbnail[url]');
  if (media) {
    const u = media.getAttribute('url');
    if (u) return u;
  }
  const tmp = document.createElement('div');
  tmp.innerHTML = html || '';
  const img = tmp.querySelector('img');
  return img ? img.src : '';
}

function updateNetStatus() {
  document.getElementById('netStatus').textContent = navigator.onLine ? '🟢 Online' : '🔴 Deadzone (Offline)';
}

function applyProUI() {
  if (isPro) {
    document.getElementById('bottomAd').classList.add('hidden');
    document.getElementById('audioBar').classList.add('no-ad');
    document.getElementById('upgradeBtn').textContent = '★ Pro';
  }
}

async function fetchFeedXML(feedUrl) {
  const relays = [
    `https://allorigins.win{encodeURIComponent(feedUrl)}`,
    `https://codetabs.com{encodeURIComponent(feedUrl)}`,
    `https://corsproxy.io{encodeURIComponent(feedUrl)}`
  ];
  for (let i = 0; i < relays.length; i++) {
    try {
      const res = await fetch(relays[i]);
      if (!res.ok) continue;
      if (i === 0) {
        const j = await res.json();
        if (j.contents) return j.contents;
      } else {
        const t = await res.text();
        if (t) return t;
      }
    } catch (e) {}
  }
  throw new Error('Proxy failed');
}

function parseXMLFeed(xmlText, feed) {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const nodes = Array.from(doc.querySelectorAll('item, entry')).slice(0, 8);
  return nodes.map((node, idx) => {
    const title = (node.querySelector('title')?.textContent || 'Untitled').trim();
    const rawDesc = node.querySelector('description, summary, content')?.textContent || '';
    const cleanText = stripTags(rawDesc);
    const linkEl = node.querySelector('link');
    const link = linkEl?.getAttribute('href') || linkEl?.textContent || '#';
    const img = extractImage(rawDesc, node);

    return {
      id: `${feed.id}_${idx}_${Date.now()}`,
      source: feed.name,
      topic: feed.topic,
      title,
      summary: cleanText.slice(0, 280) + (cleanText.length > 280 ? '...' : ''),
      fullText: cleanText,
      img,
      link: link.trim(),
      read: false,
      bookmarked: false
    };
  });
}

async function syncToday() {
  const btn = document.getElementById('syncBtn');
  const status = document.getElementById('statusMsg');
  btn.disabled = true;
  btn.textContent = '⏳ Syncing...';

  const activeFeeds = feeds.filter(f => f.active);
  let allArticles = [];
  let logs = [];

  for (const feed of activeFeeds) {
    status.textContent = `Fetching ${feed.name}...`;
    try {
      const xml = await fetchFeedXML(feed.url);
      const parsed = parseXMLFeed(xml, feed);
      allArticles = allArticles.concat(parsed);
      logs.push(`${feed.name}: ${parsed.length}`);
    } catch (e) {
      logs.push(`${feed.name}: failed`);
    }
  }

  btn.disabled = false;
  btn.textContent = '⬇ Load Today';

  if (!allArticles.length) {
    status.textContent = `⚠️ Failed (${logs.join(', ')}). Check internet.`;
    return;
  }

  const todayKey = new Date().toISOString().split('T')[0];
  editions[todayKey] = { date: todayKey, articles: allArticles };
  localStorage.setItem('dz_editions', JSON.stringify(editions));
  currentEditionKey = todayKey;
  status.textContent = `✓ Saved ${allArticles.length} stories (${logs.join(' • ')})`;
  renderEdition(editions[todayKey]);
}

function renderEdition(edition) {
  const bitesList = document.getElementById('bitesList');
  const container = document.getElementById('sectionsContainer');
  bitesList.innerHTML = '';
  container.innerHTML = '';

  let items = edition.articles || [];
  if (showOnlyBookmarks) items = items.filter(a => a.bookmarked);

  const bites = items.filter(a => !a.img).slice(0, 5);
  if (bites.length) {
    bites.forEach(b => {
      const div = document.createElement('div');
      div.className = 'bite-item';
      div.innerHTML = `<strong>${b.source}:</strong> <span class="bite-link" style="cursor:pointer;text-decoration:underline">${b.title}</span> — ${b.summary.slice(0, 110)}...`;
      div.querySelector('.bite-link').onclick = () => playArticle(b.id);
      bitesList.appendChild(div);
    });
  } else {
    bitesList.textContent = 'No text-only briefs in this edition.';
  }

  const grouped = {};
  items.forEach(a => {
    if (!grouped[a.topic]) grouped[a.topic] = [];
    grouped[a.topic].push(a);
  });

  Object.keys(grouped).forEach((topic, tIdx) => {
    const secTitle = document.createElement('div');
    secTitle.className = 'section-title';
    secTitle.textContent = topic;
    container.appendChild(secTitle);

    grouped[topic].forEach((art, idx) => {
      const card = document.createElement('article');
      card.className = 'article-card' + (art.read ? ' read' : '');
      card.innerHTML = `
        <div class="meta">${art.source} • Tap headline to listen</div>
        <h2 class="headline">🔊 ${art.title}</h2>
        ${art.img ? `<img class="article-img" src="${art.img}" alt="" onerror="this.style.display='none'" />` : ''}
        <p class="summary">${art.summary}</p>
        <div class="actions">
          <button class="listen-btn">▶ Listen</button>
          <button class="read-btn">${art.read ? '✓ Read' : 'Mark Read'}</button>
          <button class="save-btn">${art.bookmarked ? '★ Saved' : '☆ Bookmark'}</button>
          <a href="${art.link}" target="_blank" style="font-size:0.72rem;padding:4px 6px;color:var(--accent);">Source ↗</a>
        </div>
      `;
      card.querySelector('.headline').onclick = () => playArticle(art.id);
      card.querySelector('.listen-btn').onclick = () => playArticle(art.id);
      card.querySelector('.read-btn').onclick = () => toggleRead(art.id);
      card.querySelector('.save-btn').onclick = () => toggleBookmark(art.id);
      container.appendChild(card);

      if (!isPro && tIdx === 0 && idx === 1) {
        const ad = document.createElement('div');
        ad.className = 'ad-mid';
        ad.innerHTML = `🎬 <strong>Sponsor Short Video Slot (Offline Ready)</strong><br/>Upgrade to Ad-Free (£5/yr) to remove mid-paper ads.`;
        container.appendChild(ad);
      }
    });
  });
}

let speechChunks = [];
let chunkIndex = 0;

function playArticle(id) {
  const art = editions[currentEditionKey].articles.find(a => a.id === id);
  if (!art) return;
  window.speechSynthesis.cancel();
  const text = `${art.title}. ${art.fullText || art.summary}`;
  speechChunks = text.split('. ');
  chunkIndex = 0;
  document.getElementById('audioTitle').textContent = art.title;
  document.getElementById('audioBar').style.display = 'flex';
  speakChunk();
}

function speakChunk() {
  if (chunkIndex < 0) chunkIndex = 0;
  if (chunkIndex >= speechChunks.length) {
    stopAudio();
    return;
  }
  const utter = new SpeechSynthesisUtterance(speechChunks[chunkIndex]);
  utter.lang = 'en-GB';
  utter.onend = () => { chunkIndex++; speakChunk(); };
  window.speechSynthesis.speak(utter);
}

function stopAudio() {
  window.speechSynthesis.cancel();
  document.getElementById('audioBar').style.display = 'none';
}

function toggleRead(id) {
  const art = editions[currentEditionKey].articles.find(a => a.id === id);
  art.read = !art.read;
  localStorage.setItem('dz_editions', JSON.stringify(editions));
  renderEdition(editions[currentEditionKey]);
}

function toggleBookmark(id) {
  const art = editions[currentEditionKey].articles.find(a => a.id === id);
  art.bookmarked = !art.bookmarked;
  localStorage.setItem('dz_editions', JSON.stringify(editions));
  renderEdition(editions[currentEditionKey]);
}

function renderFeedsModal() {
  const box = document.getElementById('feedCheckboxes');
  box.innerHTML = '';
  feeds.forEach((f, i) => {
    const label = document.createElement('label');
    label.style.cssText = 'display:block;margin:6px 0;font-size:0.85rem;';
    label.innerHTML = `<input type="checkbox" style="width:auto;" ${f.active ? 'checked' : ''} /> <strong>${f.name}</strong> (${f.topic})`;
    label.querySelector('input').onchange = (e) => {
      if (e.target.checked && feeds.filter(x => x.active).length >= 3) {
        alert('Max 3 active feeds allowed.');
        e.target.checked = false;
        return;
      }
      feeds[i].active = e.target.checked;
      localStorage.setItem('dz_feeds_v4', JSON.stringify(feeds));
    };
    box.appendChild(label);
  });
}

function renderPastModal() {
  const list = document.getElementById('pastList');
  const keys = Object.keys(editions).sort().reverse();
  if (!keys.length) {
    list.innerHTML = '<p style="font-size:0.85rem;">No saved editions yet.</p>';
    return;
  }
  list.innerHTML = '';
  keys.forEach(k => {
    const row = document.createElement('div');
