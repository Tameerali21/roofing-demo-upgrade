/* Cole — "Never Miss a Customer" demo chat engine (roofing edition).
   100% client-side. No network calls, no tracking. Works from file:// .
   Leads persist in the browser only (localStorage key "nmc_roofing_leads").
   Test hooks: ?fast=1 skips delays; window.__maya exposes state + send(). */
(function () {
  'use strict';

  var qs = new URLSearchParams(location.search);
  var FAST = qs.get('fast') === '1';
  var NO_NUDGE = qs.get('nonudge') === '1'; /* test affordance: skip the proactive auto-open nudge */
  var LEAD_KEY = 'nmc_roofing_leads';

  /* ---------- business profile (personalizable via ?biz= etc.) ---------- */
  var BIZ = {
    name:    qs.get('biz')     || 'Coppervalley Roofing',
    tagline: qs.get('tagline') || 'Storm-Ready Roofing',
    city:    qs.get('city')    || 'Oklahoma City, OK',
    address: qs.get('addr') || qs.get('address') || '4521 N Western Ave, Oklahoma City, OK 73118',
    phone:   qs.get('phone')   || '(405) 555-0184',
    host: 'Cole'
  };
  // short ref prefix from the name's initials, e.g. "Coppervalley Roofing" -> "CR"
  BIZ.refPrefix = (BIZ.name.split(/\s+/).map(function (w) { return w.charAt(0); }).filter(function (c) { return /[A-Za-z]/.test(c); }).join('').slice(0, 2).toUpperCase()) || 'CR';

  /* apply personalization to the page */
  function personalize() {
    document.querySelectorAll('[data-biz="name"]').forEach(function (el) { el.textContent = BIZ.name; });
    document.querySelectorAll('[data-biz="tagline"]').forEach(function (el) { el.textContent = BIZ.tagline; });
    document.querySelectorAll('[data-biz="city"]').forEach(function (el) { el.textContent = BIZ.city; });
    document.querySelectorAll('[data-biz="address"]').forEach(function (el) { el.textContent = BIZ.address; });
    document.querySelectorAll('[data-biz="phone"]').forEach(function (el) { el.textContent = BIZ.phone; });
    /* tap-to-call must dial the personalized number, not the hardcoded default (fleet standard 2026-10-16):
       digits-and-plus-only in the href so a hostile ?phone= param can't smuggle markup/JS. */
    document.querySelectorAll('#call-cta, a[data-biz="phone"]').forEach(function (el) { el.setAttribute('href', 'tel:' + String(BIZ.phone).replace(/[^+\d]/g, '')); });
    document.querySelectorAll('[data-biz="host"]').forEach(function (el) { el.textContent = BIZ.host; });
    document.querySelectorAll('[data-biz="host-initial"]').forEach(function (el) { el.textContent = BIZ.host.charAt(0); });
    document.title = BIZ.name + ' — ' + BIZ.tagline + ' | ' + BIZ.city;
  }
  /* ---------- deep personalization: ?services= ?hours= ----------
     services: pipe-separated REAL service names -> rendered into the services grid (max 8).
     hours: pipe-separated "Day(s): time" pairs -> rendered into the hours table (max 6).
     Graceful fallback: the page keeps its built-in fictional content when a param is absent. */
  function dpEsc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function deepPersonalize() {
    var svc = qs.get('services');
    if (svc) {
      var items = svc.split('|').map(function (s) { return s.trim(); }).filter(function (s) { return s; }).slice(0, 8);
      var grid = document.querySelector('#services .menu-grid, #menu .menu-grid, #rooms .menu-grid, #practice .menu-grid, #services .cards');
      if (grid && items.length) {
        var isCards = grid.classList.contains('cards');
        grid.innerHTML = items.map(function (name) {
          var n = dpEsc(name);
          if (isCards) {
            return '<div class="card"><div class="ico">&#10003;</div><h3>' + n + '</h3>' +
              '<p>Offered at ' + dpEsc(BIZ.name) + ' &mdash; chat below for details &amp; pricing.</p></div>';
          }
          return '<div class="menu-card"><div class="cat">Service</div><h3>' + n + '</h3>' +
            '<p>Offered at ' + dpEsc(BIZ.name) + ' &mdash; ask ' + dpEsc(BIZ.host) + ' below for details &amp; pricing.</p></div>';
        }).join('');
      }
    }
    var hrs = qs.get('hours');
    if (hrs) {
      var rows = hrs.split('|').map(function (s) { return s.trim(); }).filter(function (s) { return s; }).slice(0, 6);
      var table = document.querySelector('table.hours') || document.querySelector('#visit table');
      if (table && rows.length) {
        var chatCell = null;
        Array.prototype.forEach.call(table.rows, function (r) {
          if (/chat/i.test(r.textContent) && r.cells[1]) chatCell = r.cells[1].innerHTML;
        });
        var html = rows.map(function (r) {
          var i = r.indexOf(':');
          var day = (i > 0 ? r.slice(0, i) : r).trim();
          var time = (i > 0 ? r.slice(i + 1) : '').trim();
          return '<tr><td>' + dpEsc(day) + '</td><td>' + dpEsc(time) + '</td></tr>';
        }).join('');
        if (chatCell) html += '<tr><td>Chat with ' + dpEsc(BIZ.host) + '</td><td>' + chatCell + '</td></tr>';
        table.innerHTML = html;
      }
    }
  }


  /* ---------- leads (localStorage only) ---------- */
  var leads = [];
  try { leads = JSON.parse(localStorage.getItem(LEAD_KEY) || '[]'); } catch (e) { leads = []; }
  function saveLead(l) {
    l.at = new Date().toISOString(); l.biz = BIZ.name;
    leads.push(l);
    try { localStorage.setItem(LEAD_KEY, JSON.stringify(leads)); } catch (e) {}
    renderInbox(); /* keep the prospect-visible inbox panel live */
  }

  /* ---------- captured-leads inbox preview (prospect-visible panel) ----------
     The after-hours card promises "Saved to your dashboard" — this panel makes
     that claim visible on the page. Reads localStorage only, everything escaped. */
  var inboxEls = null;
  function inboxDom() {
    if (!inboxEls) {
      var panel = document.getElementById('inbox-panel');
      var list = document.getElementById('inbox-list');
      var toggle = document.getElementById('inbox-toggle');
      var count = document.getElementById('inbox-count');
      if (!panel || !list || !toggle) return null;
      inboxEls = { panel: panel, list: list, toggle: toggle, count: count };
    }
    return inboxEls;
  }
  function fmtLeadTime(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return iso || '';
      return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) { return iso || ''; }
  }
  function renderInbox() {
    var dom = inboxDom();
    if (!dom) return;
    if (dom.count) dom.count.textContent = String(leads.length);
    if (!leads.length) {
      dom.list.innerHTML = '<div class="inbox-empty"><b>No leads yet.</b><br>' +
        'Try the &#127769; 11:42 PM after-hours flow in the chat &mdash; the captured lead will appear right here.</div>';
      return;
    }
    dom.list.innerHTML = leads.slice().reverse().map(function (l) {
      var when = l.at
        ? '<time datetime="' + escapeHtml(l.at) + '">' + escapeHtml(fmtLeadTime(l.at)) + '</time>'
        : '&mdash;';
      var detail = (l.details && l.details !== '\u2014' && l.details !== '-')
        ? '<div class="lead-detail">&ldquo;' + escapeHtml(l.details) + '&rdquo;</div>'
        : '';
      return '<div class="lead-row">' +
        '<span class="lead-name">' + escapeHtml(l.name || '\u2014') + '</span>' +
        '<span class="lead-tag">' + escapeHtml(l.topic || 'Lead') + '</span>' +
        '<span class="lead-phone">' + escapeHtml(l.phone || '\u2014') + '</span>' +
        '<span class="lead-src">' + escapeHtml(l.source || '') + '</span>' +
        '<div class="lead-when">Captured ' + when + '</div>' +
        detail +
        '</div>';
    }).join('');
  }

  /* ---------- dom ---------- */
  var panel, msgs, chipsBox, input, bubble, unread, closeBtn;
  var opened = false, autoOpened = false, greeted = false;

  /* conversation state */
  var S = {
    mode: 'idle',          // idle | booking | afterhours | review | quiz | prep
    step: 0,
    booking: {},
    ah: {},
    quiz: {},
    prep: {},
    storm: {},
    replace: {},
    lastTopic: null
  };

  function $(id) { return document.getElementById(id); }

  function delay(ms) {
    return new Promise(function (res) { setTimeout(res, FAST ? 0 : ms); });
  }

  function scrollDown() { msgs.scrollTop = msgs.scrollHeight; }

  function el(tag, cls, html) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html !== undefined) d.innerHTML = html;
    return d;
  }

  /* ---------- rendering ---------- */
  function addUser(text) {
    var row = el('div', 'mrow user');
    row.appendChild(el('div', 'bubble', escapeHtml(text)));
    msgs.appendChild(row); scrollDown();
  }

  function addBot(html, opts) {
    var row = el('div', 'mrow bot');
    row.appendChild(el('div', 'mavatar', BIZ.host.charAt(0)));
    var b = el('div', 'bubble', html);
    row.appendChild(b);
    msgs.appendChild(row);
    if (opts && opts.notice) b.classList.add('notice');
    scrollDown();
    return b;
  }

  function addNotice(html) {
    var row = el('div', 'mrow bot');
    row.appendChild(el('div', 'notice', html));
    row.style.maxWidth = '100%';
    msgs.appendChild(row); scrollDown();
  }

  function addDashCard(rows) {
    var row = el('div', 'mrow bot');
    var card = el('div', 'dashcard');
    card.appendChild(el('div', 'dl-head', '&#128203; Saved to your dashboard'));
    rows.forEach(function (r) {
      card.appendChild(el('div', 'dl-row', '<span>' + r[0] + ':</span> <b>' + escapeHtml(r[1]) + '</b>'));
    });
    row.appendChild(card);
    row.style.maxWidth = '100%';
    msgs.appendChild(row); scrollDown();
  }

  function showTyping() {
    var row = el('div', 'mrow bot', '');
    row.id = 'maya-typing-row';
    row.appendChild(el('div', 'mavatar', BIZ.host.charAt(0)));
    var b = el('div', 'bubble typing', '<i></i><i></i><i></i>');
    row.appendChild(b);
    msgs.appendChild(row); scrollDown();
  }
  function hideTyping() {
    var t = $('maya-typing-row');
    if (t) t.remove();
  }

  function setChips(list) {
    chipsBox.innerHTML = '';
    (list || []).forEach(function (c) {
      var btn = el('button', 'chip', c.label);
      btn.type = 'button';
      btn.addEventListener('click', function () { userSays(c.value || c.label, c.silent); });
      chipsBox.appendChild(btn);
    });
    scrollDown();
  }

  function showStars() {
    chipsBox.innerHTML = '';
    var wrap = el('div', 'stars-row');
    for (var i = 1; i <= 5; i++) {
      (function (n) {
        var s = el('button', 'star-btn', '&#11088;');
        s.type = 'button';
        s.setAttribute('aria-label', n + ' star' + (n > 1 ? 's' : ''));
        s.addEventListener('click', function () { pickStars(n); });
        wrap.appendChild(s);
      })(i);
    }
    chipsBox.appendChild(wrap);
    scrollDown();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- tap-to-call helper (fleet standard, 2026-10-16) ----------
     href is digits-and-plus-only (XSS-safe even from a hostile ?phone= param);
     the visible text reuses the normal phone escaping. */
  function callLinkHtml() {
    var href = 'tel:' + String(BIZ.phone).replace(/[^+\d]/g, '');
    return '<a class="call-link" href="' + escapeHtml(href) + '">&#128222; Call ' + escapeHtml(BIZ.phone) + '</a>';
  }

  /* ---------- bot speech ---------- */
  function say(html, chips, opts) {
    showTyping();
    var wait = Math.min(700 + html.length * 6, 1900);
    return delay(wait).then(function () {
      hideTyping();
      addBot(html);
      setChips(chips);
    });
  }

  function sayMany(items) {
    // items: [{html, chips, notice, dash}]
    var p = Promise.resolve();
    items.forEach(function (it) {
      p = p.then(function () {
        showTyping();
        var wait = Math.min(600 + (it.html || '').length * 5, 1700);
        return delay(wait).then(function () {
          hideTyping();
          if (it.dash) { addDashCard(it.dash); }
          else if (it.notice) { addNotice(it.html); }
          else { addBot(it.html); }
          setChips(it.chips);
        });
      });
    });
    return p;
  }

  /* ---------- helpers ---------- */
  function makeRef() {
    var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var r = '';
    for (var i = 0; i < 5; i++) r += chars.charAt(Math.floor(Math.random() * chars.length));
    return BIZ.refPrefix + '-' + r;
  }

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* word-start keyword match (proven standard, 2026-10-03): "foreclosure" must not
     trip a "close" keyword, "recall" must not trip "call". Prefix keywords like
     'inspect'/'replac' still match; phrases keep word-start match. */
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function has(t) {
    var words = Array.prototype.slice.call(arguments, 1);
    return words.some(function (w) { return new RegExp('(^|[^a-z])' + escRe(w)).test(t); });
  }

  function digitsOf(s) { return String(s).replace(/\D/g, ''); }

  /* ---------- intent answers ---------- */
  function servicesHtml() {
    return 'Storm-first roofing, start to finish. &#127968;<br><br>' +
      '<b>Full roof replacement</b> &mdash; tear-off to final walkthrough in 1&ndash;3 days on most homes<br>' +
      '<b>Storm &amp; hail repair</b> &mdash; damage documented photo-by-photo for your insurance claim<br>' +
      '<b>Free inspections</b> &mdash; an honest read on your roof&rsquo;s real condition, in writing<br>' +
      '<b>Metal vs. shingle consults</b> &mdash; straight talk, no upsell<br><br>' +
      'Which one sounds like you?';
  }

  function replacementHtml() {
    return 'Honest numbers on a full replacement. &#129309;<br><br>' +
      'Most homes in ' + escapeHtml(BIZ.city) + ' land around <b>$8k&ndash;$18k</b> depending on size, pitch, tear-off layers, and material. ' +
      'Architectural shingles typically run <b>20&ndash;25 years</b>; standing-seam metal costs roughly <b>2&ndash;3x more</b> but can last <b>40&ndash;70 years</b>.<br><br>' +
      'Most installs finish in <b>1&ndash;3 days</b>, and you&rsquo;ll know the exact number <i>before</i> anything comes off your roof. Want a free inspection and a real written number?';
  }

  function repairHtml() {
    return 'Leaks don&rsquo;t fix themselves &mdash; but most are smaller than people fear. &#128167;<br><br>' +
      'Typical fixes &mdash; lifted or missing shingles, cracked flashing, boot repairs &mdash; usually run <b>a few hundred dollars</b>. ' +
      'The trick is finding the <i>actual</i> entry point, because water travels: a stain on the ceiling can start 10 feet away on the roof.<br><br>' +
      'That&rsquo;s exactly what our free inspection does &mdash; trace, photograph, and show you. Book one below and see what you&rsquo;re really dealing with.';
  }

  function stormHtml() {
    return 'Storm damage is our home turf. &#127787;<br><br>' +
      'Here&rsquo;s the playbook: <b>1)</b> we walk the roof and photograph <i>everything</i> &mdash; bruised shingles, lifted ridges, damaged vents &mdash; with measurements; ' +
      '<b>2)</b> you get an <b>insurance-ready report</b> you can hand straight to your adjuster; <b>3)</b> we meet the adjuster on-site if you want backup.<br><br>' +
      'One tip from experience: file sooner rather than later &mdash; most policies expect the claim within <b>a year</b> of the storm. Want us out there this week for a free post-storm inspection?';
  }

  function inspectionHtml() {
    return 'Our inspections are free, and they&rsquo;re thorough. &#128269;<br><br>' +
      'We check <b>shingle condition, flashing, vents, valleys, gutters, and attic signs of moisture</b> &mdash; then hand you a written read: what&rsquo;s urgent, what can wait, and what it&rsquo;d cost to fix. ' +
      'No pressure, no mystery line items.<br><br>' +
      'Pick a day below and I&rsquo;ll lock it in:';
  }

  function metalHtml() {
    return 'The metal vs. shingle question, answered straight. &#129693;<br><br>' +
      '<b>Architectural shingle:</b> lower upfront cost, 20&ndash;25 year lifespan, solid hail performance in Class 4 impact-rated lines.<br>' +
      '<b>Standing-seam metal:</b> roughly 2&ndash;3x the price, 40&ndash;70 year lifespan, shrugs off hail and high wind, reflects heat.<br><br>' +
      'Honest take: metal wins long-term in hail country <i>if</i> you&rsquo;re staying put. Selling in a few years? Quality shingles are the smarter spend. Want a consult on your specific roof?';
  }

  function priceHtml() {
    return 'Here&rsquo;s what things actually run around here: &#129309;<br><br>' +
      'Targeted <b>repairs</b> &mdash; usually a few hundred dollars.<br>' +
      'Full <b>replacements</b> &mdash; roughly <b>$8k&ndash;$18k</b> depending on size, pitch, and material.<br>' +
      '<b>Inspections</b> &mdash; free. Always.<br><br>' +
      'The number that matters is the one for <i>your</i> roof &mdash; and that&rsquo;s exactly what the free inspection produces, in writing, before any work starts.';
  }

  function hoursHtml() {
    return '<b>Our hours:</b><br>Mon&ndash;Fri &middot; 8 AM &ndash; 6 PM<br>Saturday &middot; 9 AM &ndash; 2 PM<br>Sunday &middot; closed<br><br>' +
      'But here&rsquo;s the thing &mdash; <b>I&rsquo;m here 24/7</b>, so storm damage, leaks and inspection bookings never have to wait for morning. Want to book one?';
  }

  function defaultChips() {
    return [
      { label: '&#127968; Our services' },
      { label: '&#128197; Book free inspection' },
      { label: '&#127769; After-hours demo' },
      { label: '&#11088; Rate your experience' },
      { label: '&#129522; 60-sec roof quiz', value: 'quiz' },
      { label: '&#128203; 60-sec consult-prep quiz', value: 'prep quiz' },
      { label: '&#128737; 60-sec storm-ready quiz', value: 'storm quiz' },
      { label: '&#128260; 60-sec replacement quiz', value: 'replacement quiz' },
      { label: '&#129534; 60-sec insurance-claim quiz', value: 'insurance quiz' },
      { label: '&#128167; 60-sec gutter quiz', value: 'gutter quiz' },
      { label: '&#129699; 60-sec leak quiz', value: 'leak quiz' },
      { label: '&#127780; 60-sec ventilation quiz', value: 'ventilation quiz' }
    ];
  }

  function greet() {
    greeted = true;
    return say(
      'Hi there! I\'m <b>' + escapeHtml(BIZ.host) + '</b>, ' + escapeHtml(BIZ.name) + '\'s coordinator. &#127968;<br><br>' +
      'Ask me about <b>storm damage</b>, <b>replacements</b> or <b>repair costs</b> &mdash; or I can <b>book your free inspection</b> right now. What can I help with?',
      defaultChips()
    );
  }

  /* ---------- booking flow (free inspection) ---------- */
  var INTERESTS = ['Storm damage', 'Full replacement', 'Repairs', 'Metal vs shingle consult'];

  function startBooking() {
    S.mode = 'booking'; S.step = 0; S.booking = {};
    return say('Love it &mdash; let&rsquo;s get you on the schedule. <b>What brings you in?</b>',
      INTERESTS.map(function (r) { return { label: r }; }));
  }

  function bookingStep(text) {
    var t = text.toLowerCase().trim();
    if (S.step === 0) {
      var interest = 'Free inspection';
      if (has(t, 'storm', 'hail', 'tornado', 'wind')) interest = 'Storm damage';
      else if (has(t, 'replac', 'new roof')) interest = 'Full replacement';
      else if (has(t, 'repair', 'leak', 'fix', 'patch')) interest = 'Repairs';
      else if (has(t, 'metal', 'shingle', 'consult')) interest = 'Metal vs shingle consult';
      S.booking.interest = interest; S.step = 1;
      return say('<b>' + escapeHtml(interest) + '</b> &mdash; got it. <b>What&rsquo;s your name?</b>');
    }
    if (S.step === 1) {
      var name = text.trim();
      if (name.length < 2 || name.length > 40) {
        return say('And your <b>name</b> for the inspection?');
      }
      S.booking.name = name; S.step = 2;
      return say('Thanks, ' + escapeHtml(cap(name.split(' ')[0])) +
        '! Want a <b>text reminder</b> before your inspection? Drop your number &mdash; or skip it.',
        [{ label: 'Skip', value: 'skip' }]);
    }
    if (S.step === 2) {
      var digits = digitsOf(t);
      if (t !== 'skip' && digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(or tap Skip)</i>',
          [{ label: 'Skip', value: 'skip' }]);
      }
      if (t !== 'skip') S.booking.phone = text.trim();
      S.step = 3;
      return say('<b>Which day</b> works best for your inspection?',
        [{ label: 'Tomorrow' }, { label: 'Saturday' }, { label: 'Monday' }, { label: 'Wednesday' }]);
    }
    if (S.step === 3) {
      var day = 'Saturday';
      if (has(t, 'tomorrow', 'today')) day = 'Tomorrow';
      else {
        var dm = t.match(/monday|tuesday|wednesday|thursday|friday|saturday|sunday/);
        if (dm) day = cap(dm[0]);
      }
      S.booking.day = day; S.step = 4;
      return say('<b>' + escapeHtml(day) + '</b> it is. <b>Morning or afternoon</b> &mdash; what time suits you?',
        [{ label: '9:00 AM' }, { label: '12:30 PM' }, { label: '3:00 PM' }]);
    }
    if (S.step === 4) {
      var tm = t.match(/\d{1,2}(:\d{2})?\s*(am|pm)?/);
      if (!tm) {
        return say('What <b>time</b> should I hold for you? <i>(e.g. 3:00 PM)</i>',
          [{ label: '9:00 AM' }, { label: '3:00 PM' }]);
      }
      var time = text.trim();
      if (!/am|pm/i.test(time)) time += ' PM';
      var ref = makeRef();
      S.booking.ref = ref;
      var line = '<b>&#9989; You\'re booked!</b><br><br><b>Free inspection</b> &middot; ' +
        escapeHtml(S.booking.day) + ' at <b>' + escapeHtml(time) + '</b><br>For: <b>' + escapeHtml(S.booking.interest) + '</b><br>Name: <b>' + escapeHtml(S.booking.name) + '</b><br>' +
        'Reference: <span class="ref">' + ref + '</span><br><br>';
      if (S.booking.phone) line += 'We\'ll text your reminder. ';
      line += 'Our crew brings the ladder &mdash; you just bring the questions. Anything else I can help with?<br><br>Prefer to talk it through? ' + callLinkHtml();
      S.mode = 'idle'; S.step = 0;
      return say(line, [{ label: '&#127968; Our services' }, { label: '&#128336; Hours & location' }]);
    }
  }

  /* ---------- after-hours lead capture (the money flow) ---------- */
  var AH_TOPICS = {
    storm:       { label: 'Storm damage',      prompt: 'Tell me about the damage &mdash; <i>hail, missing shingles, leaks, fallen branches &mdash; anything you saw</i>' },
    replacement: { label: 'Replacement quote', prompt: 'Tell me about the roof &mdash; <i>age, material, any leaks</i> &mdash; and the morning crew will come prepared' },
    repair:      { label: 'Repair',            prompt: 'What needs fixing? <i>leaks, missing shingles, gutters &mdash; anything helps</i>' }
  };

  function startAfterHours() {
    S.mode = 'afterhours'; S.step = 0; S.ah = {};
    return sayMany([
      {
        notice: true,
        html: '&#127769; <b>It\'s 11:42 PM</b> &mdash; the office is closed right now, but I\'m ' + escapeHtml(BIZ.host) +
          ', ' + escapeHtml(BIZ.name) + '\'s coordinator, and I\'m still here. <b>Storm damage doesn&rsquo;t wait till morning &mdash; neither do we.</b>'
      },
      {
        html: 'What can I capture for the morning crew?',
        chips: [
          { label: '&#127787; Storm damage', value: 'storm' },
          { label: '&#127968; Replacement quote', value: 'replacement' },
          { label: '&#128295; Repair', value: 'repair' }
        ]
      }
    ]);
  }

  function afterHoursStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      var key = 'storm';
      var tl = t.toLowerCase();
      if (has(tl, 'replac', 'new roof', 'quote')) key = 'replacement';
      else if (has(tl, 'repair', 'leak', 'fix')) key = 'repair';
      else if (has(tl, 'storm', 'hail', 'damage')) key = 'storm';
      S.ah.topic = AH_TOPICS[key].label; S.ah.key = key; S.step = 1;
      return say('<b>' + escapeHtml(S.ah.topic) + '</b> &mdash; noted. What <b>name</b> should I save this under?');
    }
    if (S.step === 1) {
      if (t.length < 2 || t.length > 40 || /\d/.test(t)) {
        return say('What <b>name</b> should I save this under?');
      }
      S.ah.name = t; S.step = 2;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the morning crew to reach you?');
    }
    if (S.step === 2) {
      var digits = digitsOf(t);
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.ah.phone = t; S.step = 3;
      return say('Got it. ' + AH_TOPICS[S.ah.key].prompt,
        [{ label: 'Skip', value: 'skip' }]);
    }
    if (S.step === 3) {
      S.ah.details = (t.toLowerCase() === 'skip') ? '—' : t;
      saveLead({ name: S.ah.name, phone: S.ah.phone, topic: S.ah.topic, details: S.ah.details, source: 'after-hours 11:42 PM' });
      S.mode = 'idle'; S.step = 0;
      return sayMany([
        { html: '<b>&#9989; Saved!</b> The morning crew will follow up <b>first thing</b> &mdash; storm calls go to the front of the day&rsquo;s route. No need to wonder if anyone saw your message.' },
        {
          dash: [
            ['New lead', S.ah.name],
            ['Phone', S.ah.phone],
            ['Topic', S.ah.topic],
            ['Details', S.ah.details],
            ['Captured', '11:42 PM (after hours)']
          ]
        },
        {
          html: 'That&rsquo;s the whole point &mdash; <b>every late-night inquiry becomes a morning follow-up</b>, not a job lost to the roofer down the street. Anything else tonight?',
          chips: defaultChips()
        }
      ]);
    }
  }

  /* ---------- review routing ---------- */
  function startReview() {
    S.mode = 'review'; S.step = 0;
    return say('We\'d love to hear it &mdash; <b>how was your experience?</b> Tap the stars:').then(function () {
      showStars();
    });
  }

  function pickStars(n) {
    chipsBox.innerHTML = '';
    addUser('\u2B50'.repeat(n));
    if (n === 5) {
      S.mode = 'idle';
      say('That made our whole crew&rsquo;s day! &#128525;<br><br>Would you <b>share that on Google</b>? It genuinely keeps a local roofer like us thriving.',
        [{ label: 'Not now', value: 'not now' }]).then(function () {
          var row = document.querySelector('#maya-msgs .mrow.bot:last-child .bubble');
          if (row) {
            var a = document.createElement('a');
            a.className = 'gbtn'; a.href = 'https://www.google.com/maps'; a.target = '_blank'; a.rel = 'noopener';
            a.textContent = '\u2B50 Leave a Google review';
            row.appendChild(document.createElement('br'));
            row.appendChild(a); scrollDown();
          }
        });
    } else {
      S.mode = 'review'; S.step = 1;
      say('Thank you for being honest &mdash; that&rsquo;s how we get better. <b>What could we do better</b> next time?');
    }
  }

  function reviewStep(text) {
    S.mode = 'idle'; S.step = 0;
    saveLead({ name: '(review feedback)', phone: '—', topic: 'Private feedback', details: text.trim(), source: 'review routing' });
    return say('<b>Noted &mdash; truly.</b> Our owner will personally follow up on this.<br><br>' +
      'We&rsquo;d love a second chance to earn those last stars. Can I book you a free inspection?',
      [{ label: '&#128197; Book free inspection' }, { label: 'No thanks', value: 'no thanks' }]);
  }

  /* ---------- 60-sec roof quiz (lead-capture, fleet port 2026-10-24) ----------
     HONESTY (hard rule): Cole NEVER invents prices, outcomes, availability, or
     guarantees — the quiz promises a personalized roof plan plus a free inspection
     and an exact written quote AT THE VISIT, never fabricated specifics. */
  var QUIZ_CONCERNS = ['Storm / hail damage', 'Leak or water stain', 'Old roof replacement', 'Metal vs shingle', 'Gutters & flashing'];
  var QUIZ_TIMELINES = ['ASAP', 'This week', 'This month', 'Just exploring'];

  function canonChoice(t, options) {
    var tl = t.toLowerCase();
    for (var i = 0; i < options.length; i++) {
      if (tl === options[i].toLowerCase()) return options[i];
    }
    return t.trim().slice(0, 60); /* free text accepted, length-capped */
  }

  function startQuiz() {
    S.mode = 'quiz'; S.step = 0; S.quiz = {};
    return say('The <b>60-second roof quiz!</b> &#129522;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>roof profile</b> &mdash; then I&rsquo;ll put together a <b>personalized roof plan</b> for your home. No spam, no guesswork.<br><br>' +
      '<b>What&rsquo;s going on with your roof?</b>',
      QUIZ_CONCERNS.map(function (c) { return { label: c }; }));
  }

  function quizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.quiz.concern = canonChoice(t, QUIZ_CONCERNS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.quiz.concern) + '</b>. &#127968;<br><br><b>When</b> are you thinking of getting it looked at?',
        QUIZ_TIMELINES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.quiz.timeline = canonChoice(t, QUIZ_TIMELINES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.quiz.timeline) + '</b>. &#127968;<br><br><b>What&rsquo;s your name</b> for the roof profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the roof profile?');
      }
      S.quiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your roof plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.quiz.phone = t;
      return finishQuiz();
    }
  }

  function finishQuiz() {
    var q = S.quiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Roof quiz — qualified lead',
      details: 'Concern ' + q.concern + ' · Timeline ' + q.timeline,
      source: 'roof quiz'
    });
    S.mode = 'idle'; S.step = 0; S.quiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129522;<br><br>Here&rsquo;s your roof profile:' },
      {
        dash: [
          ['Concern', q.concern],
          ['Timeline', q.timeline]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized roof plan</b> and send it to your number. ' +
          'Your <b>free inspection</b> produces an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec consult-prep quiz (fleet second-quiz port, 2026-10-29) ----------
     Adapted to roofing's own state machine (S.mode='prep', prepStep,
     finishPrepQuiz) — not HVAC's step.flow pattern.
     HONESTY (hard rule): Cole NEVER invents prices, outcomes, availability, or
     guarantees — the quiz promises a personalized roof plan plus a free
     inspection and an exact written quote AT THE VISIT, plus what to have
     ready for the visit, never fabricated specifics. */
  var PREP_PRIORS = ['Never had roof work', 'Had repairs before', 'Had a full replacement before'];
  var PREP_PRIORITIES = ['Stop leaks fast', 'Storm-proof my roof', 'Lower energy bills', 'Boost curb appeal'];

  function startPrepQuiz() {
    S.mode = 'prep'; S.step = 0; S.prep = {};
    return say('The <b>60-second consult-prep quiz!</b> &#128203;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>consult-prep profile</b> &mdash; then I&rsquo;ll put together a <b>personalized roof plan</b> for your home, plus what to have ready for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s your roofing experience?</b>',
      PREP_PRIORS.map(function (c) { return { label: c }; }));
  }

  function prepStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.prep.prior = canonChoice(t, PREP_PRIORS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.prep.prior) + '</b>. &#128203;<br><br><b>What matters most</b> for your visit?',
        PREP_PRIORITIES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.prep.priority = canonChoice(t, PREP_PRIORITIES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.prep.priority) + '</b> it is. &#128203;<br><br><b>What&rsquo;s your name</b> for the consult-prep profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the consult-prep profile?');
      }
      S.prep.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your roof plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.prep.phone = t;
      return finishPrepQuiz();
    }
  }

  function finishPrepQuiz() {
    var q = S.prep;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Consult-prep quiz — qualified lead',
      details: 'Prior ' + q.prior + ' · Priority ' + q.priority,
      source: 'consult-prep quiz'
    });
    S.mode = 'idle'; S.step = 0; S.prep = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128203;<br><br>Here&rsquo;s your consult-prep profile:' },
      {
        dash: [
          ['Prior', q.prior],
          ['Priority', q.priority]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized roof plan</b> built around your priority and send it to your number, plus what to have ready for the visit (photos of any leaks or damage and your roof&rsquo;s approximate age, if you have them handy), so the visit is all signal, no guesswork. ' +
          'Your <b>free inspection</b> produces an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec storm-ready quiz (fleet third-quiz port, 2026-11-04) ----------
     Adapted to roofing's own state machine (S.mode='storm', stormStep,
     finishStormQuiz) — not another niche's step.flow pattern.
     HONESTY (hard rule): Cole NEVER invents prices, outcomes, availability, or
     guarantees — the quiz promises a personalized storm-ready plan plus a free
     inspection and an exact written quote AT THE VISIT, plus what to have
     ready for the visit, never fabricated specifics. */
  var STORM_ROOFS = ['Shingle', 'Metal', 'Tile', 'Not sure yet'];
  var STORM_WORRIES = ['Leaks', 'Hail damage', 'Wind / missing shingles', 'Old roof age'];

  function startStormQuiz() {
    S.mode = 'storm'; S.step = 0; S.storm = {};
    return say('The <b>60-second storm-ready quiz!</b> &#128737;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>storm-ready profile</b> &mdash; then I&rsquo;ll put together a <b>personalized storm-ready plan</b> for your home, plus what to have ready for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of roof</b> is on your home?',
      STORM_ROOFS.map(function (c) { return { label: c }; }));
  }

  function stormStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.storm.roof = canonChoice(t, STORM_ROOFS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.storm.roof) + '</b>. &#128737;<br><br><b>What worries you most</b> when a storm rolls in?',
        STORM_WORRIES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.storm.worry = canonChoice(t, STORM_WORRIES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.storm.worry) + '</b> it is. &#128737;<br><br><b>What&rsquo;s your name</b> for the storm-ready profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the storm-ready profile?');
      }
      S.storm.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your storm-ready plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.storm.phone = t;
      return finishStormQuiz();
    }
  }

  function finishStormQuiz() {
    var q = S.storm;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Storm-ready quiz — qualified lead',
      details: 'Roof ' + q.roof + ' · Worry ' + q.worry,
      source: 'storm quiz'
    });
    S.mode = 'idle'; S.step = 0; S.storm = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128737;<br><br>Here&rsquo;s your storm-ready profile:' },
      {
        dash: [
          ['Roof', q.roof],
          ['Worry', q.worry]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized storm-ready plan</b> built around your worry and send it to your number, plus what to have ready for the visit (photos of any damage and your roof&rsquo;s approximate age, if you have them handy), so the visit is all signal, no guesswork. ' +
          'Your <b>free inspection</b> produces an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec replacement quiz (fleet fourth-quiz port, 2026-11-09) ----------
     Adapted to roofing's own state machine (S.mode='replace', replaceStep,
     finishReplaceQuiz) — not another niche's step.flow pattern.
     HONESTY (hard rule): Cole NEVER invents prices, outcomes, availability, or
     guarantees — the quiz promises a personalized replacement plan plus a free
     inspection and an exact written quote AT THE VISIT, plus what to have
     ready for the visit, never fabricated specifics. */
  var REPLACE_AGES = ['Under 10 years', '10–20 years', 'Over 20 years', 'Not sure'];
  var REPLACE_TIMELINES = ['This month', 'Next 1–3 months', 'Just planning ahead', 'Not sure yet'];

  function startReplaceQuiz() {
    S.mode = 'replace'; S.step = 0; S.replace = {};
    return say('The <b>60-second replacement quiz!</b> &#128260;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>replacement profile</b> &mdash; then I&rsquo;ll put together a <b>personalized replacement plan</b> for your home, plus what to have ready for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: how old</b> is the roof on your home?',
      REPLACE_AGES.map(function (c) { return { label: c }; }));
  }

  function replaceStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.replace.age = canonChoice(t, REPLACE_AGES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.replace.age) + '</b>. &#128260;<br><br><b>When</b> are you thinking of replacing it?',
        REPLACE_TIMELINES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.replace.timeline = canonChoice(t, REPLACE_TIMELINES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.replace.timeline) + '</b> it is. &#128260;<br><br><b>What&rsquo;s your name</b> for the replacement profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the replacement profile?');
      }
      S.replace.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your replacement plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.replace.phone = t;
      return finishReplaceQuiz();
    }
  }

  function finishReplaceQuiz() {
    var q = S.replace;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Replacement quiz — qualified lead',
      details: 'Age ' + q.age + ' · Timeline ' + q.timeline,
      source: 'replacement quiz'
    });
    S.mode = 'idle'; S.step = 0; S.replace = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128260;<br><br>Here&rsquo;s your replacement profile:' },
      {
        dash: [
          ['Age', q.age],
          ['Timeline', q.timeline]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized replacement plan</b> built around your roof&rsquo;s age and timeline and send it to your number, plus what to have ready for the visit (photos of any leaks or damage and your roof&rsquo;s approximate age, if you have them handy), so the visit is all signal, no guesswork. ' +
          'Your <b>free inspection</b> produces an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec insurance-claim quiz (fleet fifth-quiz port, 2026-11-14) ----------
     Adapted to roofing's own state machine (S.mode='insurance', insuranceStep,
     finishInsuranceQuiz) — not another niche's step.flow pattern.
     HONESTY (hard rule): Cole NEVER invents prices, claim outcomes, approval
     guarantees, coverage, or availability — the quiz promises a personalized
     insurance-claim plan plus a free inspection, insurance-ready documentation,
     and an exact written quote AT THE VISIT, plus what to have ready for the
     visit, never fabricated specifics. */
  var INS_DAMAGES = ['Hail damage', 'Wind / missing shingles', 'Leak / water damage', 'Old roof wear'];
  var INS_CLAIMS = ['Not filed yet', 'Filed — waiting on adjuster', 'Claim denied', 'Just exploring'];

  function startInsuranceQuiz() {
    S.mode = 'insurance'; S.step = 0; S.insurance = {};
    return say('The <b>60-second insurance-claim quiz!</b> &#129534;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>insurance-claim profile</b> &mdash; then I&rsquo;ll put together a <b>personalized insurance-claim plan</b> for your home, plus what to have ready for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what kind of damage</b> are we dealing with?',
      INS_DAMAGES.map(function (c) { return { label: c }; }));
  }

  function insuranceStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.insurance.damage = canonChoice(t, INS_DAMAGES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.insurance.damage) + '</b>. &#129534;<br><br><b>Where does your claim stand</b> right now?',
        INS_CLAIMS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.insurance.claim = canonChoice(t, INS_CLAIMS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.insurance.claim) + '</b> it is. &#129534;<br><br><b>What&rsquo;s your name</b> for the insurance-claim profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the insurance-claim profile?');
      }
      S.insurance.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your insurance-claim plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.insurance.phone = t;
      return finishInsuranceQuiz();
    }
  }

  function finishInsuranceQuiz() {
    var q = S.insurance;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Insurance-claim quiz — qualified lead',
      details: 'Damage ' + q.damage + ' · Claim ' + q.claim,
      source: 'insurance quiz'
    });
    S.mode = 'idle'; S.step = 0; S.insurance = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129534;<br><br>Here&rsquo;s your insurance-claim profile:' },
      {
        dash: [
          ['Damage', q.damage],
          ['Claim', q.claim]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized insurance-claim plan</b> built around your damage and claim status and send it to your number, plus what to have ready for the visit (photos of any damage and your claim number or adjuster letter, if you have them handy), so the visit is all signal, no guesswork. ' +
          'Your <b>free inspection</b> produces an <b>insurance-ready report</b> for your adjuster and an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec gutter quiz (fleet sixth-quiz port, 2026-11-20) ----------
     Adapted to roofing's own state machine (S.mode='gutter', gutterStep,
     finishGutterQuiz) — not another niche's step.flow pattern.
     HONESTY (hard rule): Cole NEVER invents prices, outcomes, availability, or
     guarantees — the quiz promises a personalized gutter plan plus a free
     inspection and an exact written quote AT THE VISIT, plus what to have
     ready for the visit, never fabricated specifics. */
  var GUTTER_SITUATIONS = ['Clogged', 'Leaking', 'Sagging', 'Gutter guards'];
  var GUTTER_CONCERNS = ['Water pooling by the foundation', 'Overflow in heavy rain', 'Stains or peeling paint', 'Just want a check-up'];

  function startGutterQuiz() {
    S.mode = 'gutter'; S.step = 0; S.gutter = {};
    return say('The <b>60-second gutter quiz!</b> &#128167;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>gutter profile</b> &mdash; then I&rsquo;ll put together a <b>personalized gutter plan</b> for your home, plus what to have ready for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s going on</b> with your gutters?',
      GUTTER_SITUATIONS.map(function (c) { return { label: c }; }));
  }

  function gutterStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.gutter.gutter = canonChoice(t, GUTTER_SITUATIONS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.gutter.gutter) + '</b>. &#128167;<br><br><b>What worries you most</b> about your gutters?',
        GUTTER_CONCERNS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.gutter.concern = canonChoice(t, GUTTER_CONCERNS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.gutter.concern) + '</b> it is. &#128167;<br><br><b>What&rsquo;s your name</b> for the gutter profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the gutter profile?');
      }
      S.gutter.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your gutter plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.gutter.phone = t;
      return finishGutterQuiz();
    }
  }

  function finishGutterQuiz() {
    var q = S.gutter;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Gutter quiz — qualified lead',
      details: 'Gutter ' + q.gutter + ' · Concern ' + q.concern,
      source: 'gutter quiz'
    });
    S.mode = 'idle'; S.step = 0; S.gutter = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128167;<br><br>Here&rsquo;s your gutter profile:' },
      {
        dash: [
          ['Gutter', q.gutter],
          ['Concern', q.concern]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized gutter plan</b> built around your gutter situation and concern and send it to your number, plus what to have ready for the visit (photos of any overflow or sagging and your gutters&rsquo; approximate age, if you have them handy), so the visit is all signal, no guesswork. ' +
          'Your <b>free inspection</b> produces an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec leak quiz (fleet seventh-quiz port, 2026-12-02) ----------
     Adapted to roofing's own state machine (S.mode='leak', leakStep,
     finishLeakQuiz) — not another niche's step.flow pattern.
     HONESTY (hard rule): Cole NEVER invents prices, outcomes, availability, or
     guarantees — the quiz promises a personalized leak plan plus a free
     inspection and an exact written quote AT THE VISIT, plus what to have
     ready for the visit, never fabricated specifics. */
  var LEAK_SPOTS = ['Ceiling stain', 'Wall stain', 'Attic drip', 'Not sure yet'];
  var LEAK_SEVERITIES = ['Slow drip', 'Steady leak', 'Heavy / storm-driven', 'Just a stain, no active drip'];

  function startLeakQuiz() {
    S.mode = 'leak'; S.step = 0; S.leak = {};
    return say('The <b>60-second leak quiz!</b> &#129699;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>leak profile</b> &mdash; then I&rsquo;ll put together a <b>personalized leak plan</b> for your home, plus what to have ready for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: where&rsquo;s the leak showing up?</b>',
      LEAK_SPOTS.map(function (c) { return { label: c }; }));
  }

  function leakStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.leak.spot = canonChoice(t, LEAK_SPOTS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.leak.spot) + '</b>. &#129699;<br><br><b>How bad is it</b> right now?',
        LEAK_SEVERITIES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.leak.severity = canonChoice(t, LEAK_SEVERITIES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.leak.severity) + '</b> it is. &#129699;<br><br><b>What&rsquo;s your name</b> for the leak profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the leak profile?');
      }
      S.leak.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your leak plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.leak.phone = t;
      return finishLeakQuiz();
    }
  }

  function finishLeakQuiz() {
    var q = S.leak;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Leak quiz — qualified lead',
      details: 'Spot ' + q.spot + ' · Severity ' + q.severity,
      source: 'leak quiz'
    });
    S.mode = 'idle'; S.step = 0; S.leak = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129699;<br><br>Here&rsquo;s your leak profile:' },
      {
        dash: [
          ['Spot', q.spot],
          ['Severity', q.severity]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized leak plan</b> built around where the leak is showing and how bad it is and send it to your number, plus what to have ready for the visit (photos of the stain or drip and where it shows up, if you have them handy), so the visit is all signal, no guesswork. ' +
          'Your <b>free inspection</b> produces an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec ventilation quiz (fleet eighth-quiz port, 2026-12-07) ----------
     Adapted to roofing's own state machine (S.mode='ventilation', ventStep,
     finishVentQuiz) — not another niche's step.flow pattern.
     HONESTY (hard rule): Cole NEVER invents prices, outcomes, availability, or
     guarantees — the quiz promises a personalized ventilation plan plus a free
     inspection and an exact written quote AT THE VISIT, plus what to have
     ready for the visit, never fabricated specifics. */
  var VENT_CONCERNS = ['Hot attic in summer', 'Ice dams in winter', 'Moisture / musty smell', 'High energy bills'];
  var VENT_AGES = ['Under 5 years', '5–15 years', '15+ years', 'Not sure'];

  function startVentQuiz() {
    S.mode = 'ventilation'; S.step = 0; S.ventilation = {};
    return say('The <b>60-second ventilation quiz!</b> &#127780;<br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>ventilation profile</b> &mdash; then I&rsquo;ll put together a <b>personalized ventilation plan</b> for your home, plus what to have ready for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s the ventilation concern?</b>',
      VENT_CONCERNS.map(function (c) { return { label: c }; }));
  }

  function ventStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.ventilation.concern = canonChoice(t, VENT_CONCERNS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.ventilation.concern) + '</b>. &#127780;<br><br><b>How old is the roof</b> we&rsquo;d be ventilating?',
        VENT_AGES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.ventilation.age = canonChoice(t, VENT_AGES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.ventilation.age) + '</b> it is. &#127780;<br><br><b>What&rsquo;s your name</b> for the ventilation profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the ventilation profile?');
      }
      S.ventilation.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your ventilation plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.ventilation.phone = t;
      return finishVentQuiz();
    }
  }

  function finishVentQuiz() {
    var q = S.ventilation;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Ventilation quiz — qualified lead',
      details: 'Concern ' + q.concern + ' · Roof age ' + q.age,
      source: 'ventilation quiz'
    });
    S.mode = 'idle'; S.step = 0; S.ventilation = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#127780;<br><br>Here&rsquo;s your ventilation profile:' },
      {
        dash: [
          ['Concern', q.concern],
          ['Roof age', q.age]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized ventilation plan</b> built around your concern and your roof&rsquo;s age and send it to your number, plus what to have ready for the visit (photos of any stains, ice dams, or attic moisture and your roof&rsquo;s approximate age, if you have them handy), so the visit is all signal, no guesswork. ' +
          'Your <b>free inspection</b> produces an <b>exact written quote</b> before any work starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an inspection</b>, not a job lost to the roofer down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- main router ---------- */
  function route(text) {
    var t = text.toLowerCase().trim();

    if (S.mode === 'booking') return bookingStep(text);
    if (S.mode === 'afterhours') return afterHoursStep(text);
    if (S.mode === 'quiz') return quizStep(text);
    if (S.mode === 'prep') return prepStep(text);
    if (S.mode === 'storm') return stormStep(text);
    if (S.mode === 'replace') return replaceStep(text);
    if (S.mode === 'insurance') return insuranceStep(text);
    if (S.mode === 'gutter') return gutterStep(text);
    if (S.mode === 'leak') return leakStep(text);
    if (S.mode === 'ventilation') return ventStep(text);
    if (S.mode === 'review' && S.step === 1) return reviewStep(text);

    if (has(t, 'book', 'schedul', 'appoint', 'sign me up', 'slot', 'i need an inspection', 'need an inspection', 'get a quote', 'need a quote', 'want a quote', 'get an estimate', 'check my roof', 'look at my roof', 'free inspection')) return startBooking();
    if (has(t, 'after hour', 'after-hour', 'closed', 'late night', 'midnight', '11:42')) return startAfterHours();
    /* 60-sec ventilation quiz: trigger FIRST among quiz triggers — the chip value
       'ventilation quiz' contains 'quiz', so the roof quiz's word-start 'quiz'
       match would otherwise hijack it (the word-start 'buy' prefix bug class
       caught on real-estate, 2026-10-20). Audited 2026-12-07: NO earlier branch
       matches 'ventilation quiz' (no booking, after-hours, or info keyword hits
       it), so placement ahead of the leak-quiz trigger alone is sufficient. Bare
       'ventilation'/'attic ventilation' alone do NOT match the phrase
       'ventilation quiz', so they fall through to the graceful fallback. */
    if (has(t, 'ventilation quiz')) return startVentQuiz();
    /* 60-sec leak quiz: trigger FIRST among quiz triggers — the chip value
       'leak quiz' contains 'leak', so the repair branch ('repair', 'fix',
       'leak', ..., 'gutter') would otherwise hijack it into repairHtml, and
       it contains 'quiz', so the roof quiz's word-start 'quiz' match would
       hijack it too (the word-start 'buy' prefix bug class caught on
       real-estate, 2026-10-20). Bare 'leak'/'leaking' alone do NOT match the
       phrase 'leak quiz', so the repair branch stays intact. */
    if (has(t, 'leak quiz')) return startLeakQuiz();
    /* 60-sec gutter quiz: trigger FIRST among quiz triggers — the chip value
       'gutter quiz' contains 'gutter', so the repair branch ('repair', 'fix',
       'leak', ..., 'gutter') would otherwise hijack it into repairHtml, and
       it contains 'quiz', so the roof quiz's word-start 'quiz' match would
       hijack it too (the word-start 'buy' prefix bug class caught on
       real-estate, 2026-10-20). Bare 'gutter'/'gutters' alone do NOT match
       the phrase 'gutter quiz', so the repair branch stays intact. */
    if (has(t, 'gutter quiz')) return startGutterQuiz();
    /* 60-sec insurance-claim quiz: trigger after the gutter-quiz trigger and
       before the replacement-quiz trigger AND the storm-damage branch — the chip
       value 'insurance quiz' contains 'insurance'/'claim', so the storm-damage
       branch would otherwise hijack it into stormHtml, and it contains 'quiz',
       so the roof quiz's word-start 'quiz' match would hijack it too (the
       word-start 'buy' prefix bug class caught on real-estate, 2026-10-20).
       Bare 'insurance'/'claim' alone do NOT match the phrase 'insurance quiz',
       so the storm branch stays intact. Alias 'claim quiz' rides the same trigger. */
    if (has(t, 'insurance quiz', 'claim quiz')) return startInsuranceQuiz();
    /* 60-sec replacement quiz: trigger before the storm-quiz trigger AND the
       replacement-info branch — the chip value 'replacement quiz' starts with
       'replac', so the replacement branch would otherwise hijack it into
       replacementHtml, and it contains 'quiz', so the roof quiz's word-start
       'quiz' match would hijack it too (the word-start 'buy' prefix bug class
       caught on real-estate, 2026-10-20). Bare 'replacement' alone does NOT match the phrase
       'replacement quiz', so the replacement branch stays intact. Alias
       'replace quiz' rides the same trigger. */
    if (has(t, 'replacement quiz', 'replace quiz')) return startReplaceQuiz();
    /* 60-sec storm-ready quiz: trigger BEFORE the storm-damage branch — the chip
       value 'storm quiz' starts with 'storm', so the storm branch would otherwise
       hijack it into stormHtml (the word-start 'buy' prefix bug class caught on
       real-estate, 2026-10-20). Bare 'storm' alone does NOT match the phrase
       'storm quiz', so the storm branch stays intact. Also before the prep/roof
       quiz triggers, which would hijack it via the word-start 'quiz' match. */
    if (has(t, 'storm quiz', 'storm-ready quiz')) return startStormQuiz();
    if (has(t, 'storm', 'hail', 'tornado', 'wind damage', 'hurricane', 'insurance', 'claim', 'adjuster')) return say(stormHtml(), [{ label: '&#128197; Book free inspection' }, { label: '&#127968; Our services' }]);
    if (has(t, 'metal', 'shingle', 'standing seam', 'material', 'what kind of roof', 'asphalt')) return say(metalHtml(), [{ label: '&#128197; Book free inspection' }, { label: '&#127968; Our services' }]);
    if (has(t, 'replac', 'new roof', 'old roof', 'roof age', 'how old', 'lifespan', 'reroof')) return say(replacementHtml(), [{ label: '&#128197; Book free inspection' }, { label: '&#129309; Pricing' }]);
    if (has(t, 'repair', 'fix', 'leak', 'drip', 'patch', 'missing', 'curling', 'flashing', 'gutter')) return say(repairHtml(), [{ label: '&#128197; Book free inspection' }, { label: '&#129309; Pricing' }]);
    if (has(t, 'inspect', 'checkup', 'assessment', 'estimate')) return say(inspectionHtml(), [{ label: '&#128197; Book free inspection' }]);
    if (has(t, 'review', 'rate', 'stars', 'feedback')) return startReview();
    /* 60-sec consult-prep quiz: trigger BEFORE the roof-quiz trigger — the chip
       value 'prep quiz' contains 'quiz', so the roof quiz's word-start 'quiz'
       match would otherwise hijack it into the roof quiz (the word-start 'buy'
       prefix bug class caught on real-estate, 2026-10-20). Bare 'prep' alone
       triggers nothing. */
    if (has(t, 'prep quiz', 'consult prep quiz')) return startPrepQuiz();
    /* 60-sec roof quiz: word-start keywords only — audited 2026-10-24 that NO
       roofing router keyword starts with 'qui', so the chip value 'quiz' can
       never be hijacked, and none of the trigger phrases word-start-match an
       existing keyword (the word-start 'buy' prefix bug class caught on
       real-estate, 2026-10-20, does not apply here). */
    if (has(t, 'quiz', 'roof quiz', 'find my roof', 'match quiz')) return startQuiz();
    if (has(t, 'price', 'cost', 'how much', 'expensive', 'cheap', '$$', 'what does it run', 'financ')) return say(priceHtml(), [{ label: '&#127968; Our services' }, { label: '&#128197; Book free inspection' }]);
    if (has(t, 'hour', 'open', 'close', 'when do you', 'what time')) return say(hoursHtml(), [{ label: '&#128197; Book free inspection' }]);
    if (has(t, 'where', 'address', 'location', 'direction', 'find you', 'service area', 'based', 'serve')) {
      return say('Find us at <b>' + escapeHtml(BIZ.address) + '</b> &mdash; free parking out front. &#128205;<br><br>' + callLinkHtml() + ' &mdash; we&rsquo;re happy to help anytime.',
        [{ label: '&#128197; Book free inspection' }]);
    }
    if (has(t, 'human', 'person', 'real person', 'call you', 'phone number', 'speak to', 'crew', 'owner')) return say('Of course &mdash; ' + callLinkHtml() + ' during open hours and a real human picks up. But honestly? I can handle <b>inspections, pricing, and storm claims</b> right here, even at 2 AM. &#128521;', defaultChips());
    if (has(t, 'thank', 'thanks', 'thx', 'great', 'awesome', 'perfect')) return say('Anytime! That&rsquo;s what I&rsquo;m here for. &#127968;', defaultChips());
    if (has(t, 'bye', 'goodbye', 'see you', 'later')) { S.mode = 'idle'; return say('Stay dry up there &mdash; see you soon at ' + escapeHtml(BIZ.name) + '! &#127968;'); }
    if (/\b(hi+|hello|hey+|hola|yo)\b/.test(t) || has(t, 'good morning', 'good evening')) return say('Hey hey! &#128075; What can I do for you &mdash; <b>storm damage</b>, <b>replacements</b>, or shall I <b>book your free inspection</b>?', defaultChips());
    if (has(t, 'no thanks', 'not now', 'nope', "i'm good", 'im good')) { S.mode = 'idle'; return say('No worries at all! I&rsquo;m here whenever you need me. &#127968;', defaultChips()); }

    /* graceful fallback — never dead-ends */
    S.lastTopic = text;
    return say('Great question &mdash; let me have the crew confirm that for you. &#128172;<br><br>Meanwhile, can I help with a <b>free inspection</b>, our <b>services</b>, or <b>storm damage</b>?',
      [{ label: '&#128197; Book free inspection' }, { label: '&#127968; Our services' }, { label: '&#128336; Hours & location' }]);
  }

  function userSays(text, silent) {
    if (!text || !text.trim()) return Promise.resolve();
    text = text.trim();
    setChips([]);
    if (!silent) addUser(text);
    return route(text);
  }

  /* ---------- open / close ---------- */
  function openPanel(silent) {
    opened = true;
    panel.classList.add('open');
    bubble.classList.add('hidden');
    unread.classList.add('hidden');
    if (!greeted && !silent) greet();
  }
  function closePanel() {
    opened = false;
    panel.classList.remove('open');
    bubble.classList.remove('hidden');
  }

  function init() {
    panel = $('maya-panel'); msgs = $('maya-msgs'); chipsBox = $('maya-chips');
    input = $('maya-input'); bubble = $('maya-bubble'); unread = $('maya-unread'); closeBtn = $('maya-close');
    personalize();
    deepPersonalize();

    /* bubble click greets normally; hero CTA passes silent=true to skip straight to booking */
    bubble.addEventListener('click', function () { openPanel(); });
    closeBtn.addEventListener('click', closePanel);
    $('maya-send').addEventListener('click', function () { userSays(input.value); input.value = ''; input.focus(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { userSays(input.value); input.value = ''; }
    });

    /* site CTAs jump into flows */
    document.querySelectorAll('[data-action="book"]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        openPanel(true); /* silent: goes straight to booking, no greeting */
        setTimeout(function () { if (S.mode === 'idle') startBooking(); }, FAST ? 50 : 600);
      });
    });
    document.querySelectorAll('[data-action="storm"]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        openPanel(true);
        setTimeout(function () { if (S.mode === 'idle') userSays('storm damage help', true); }, FAST ? 50 : 600);
      });
    });

    /* captured-leads inbox toggle (prospect-visible "Saved to your dashboard") */
    var idom = inboxDom();
    if (idom) {
      renderInbox();
      idom.toggle.addEventListener('click', function () {
        var isHidden = idom.panel.hasAttribute('hidden');
        if (isHidden) { idom.panel.removeAttribute('hidden'); renderInbox(); }
        else { idom.panel.setAttribute('hidden', ''); }
        idom.toggle.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
      });
    }

    /* proactive nudge — once, ~8s in (?nonudge=1 skips it for the bubble-click test) */
    if (!NO_NUDGE) setTimeout(function () {
      if (!opened && !autoOpened) {
        autoOpened = true;
        unread.classList.remove('hidden');
        bubble.classList.add('hidden');
        panel.classList.add('open');
        opened = true;
        if (!greeted) greet();
      }
    }, FAST ? 600 : 8000);

    /* test hooks */
    window.__maya = {
      BIZ: BIZ, S: S,
      send: function (t) { openPanel(); return userSays(t); },
      open: openPanel, close: closePanel,
      pickStars: pickStars,
      saveLead: saveLead,
      renderInbox: renderInbox,
      getLeads: function () { return leads; },
      clearLeads: function () { leads = []; try { localStorage.removeItem(LEAD_KEY); } catch (e) {} renderInbox(); }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
