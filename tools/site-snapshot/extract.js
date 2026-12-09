// Runs INSIDE the browser on a live nerinefloral.com page (via Playwright's
// page.evaluate). Reads Squarespace 7.1 "fluid engine" sections and returns
// them as plain data the storefront's GridSection renders.
//
// This is the same extraction that was developed and checked against the live
// site in a real browser in Dec 2026. Two Squarespace details it depends on:
//
// - Each block's grid placement lives in an inline <style>: the FIRST
//   grid-area is the mobile placement (8-column grid), and the one inside
//   `@media (min-width: 768px)` is desktop (24 columns). Getting these
//   backwards puts every desktop block in a narrow left column.
// - Rows are declared as `grid-template-rows: repeat(N, …)` per section,
//   mobile first, then desktop, with a `--row-height-scaling-factor`.
//
// Keep it self-contained (no imports, no closures over Node values): Playwright
// serialises the function source into the page.

export function extractPage({ scope = 'main' } = {}) {
  const ALLOWED = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'A', 'STRONG', 'EM', 'B', 'I', 'BR', 'UL', 'OL', 'LI', 'SPAN', 'S', 'U', 'BLOCKQUOTE', 'SUP', 'SUB']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE']);
  const abs = (u) => {
    if (!u) return null;
    try {
      const x = new URL(u, location.href);
      x.search = '';
      return x.href;
    } catch {
      return null;
    }
  };

  // Whitelisted, attribute-stripped HTML: keeps headings/paragraph size
  // classes (lg/sm), links and alignment, drops Squarespace's wrappers.
  function clean(node) {
    let out = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) {
        out += c.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;');
        continue;
      }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName;
      if (SKIP.has(tag)) continue;
      if (!ALLOWED.has(tag) || tag === 'SPAN') {
        out += clean(c);
        continue;
      }
      let attrs = '';
      if (tag === 'A') {
        const h = c.getAttribute('href');
        if (h) attrs += ` href="${h.replace(/"/g, '&quot;')}"`;
        if (c.target === '_blank') attrs += ' target="_blank"';
      }
      if (tag === 'P' || /^H\d$/.test(tag)) {
        if (c.classList.contains('sqsrte-large')) attrs += ' class="lg"';
        if (c.classList.contains('sqsrte-small')) attrs += ' class="sm"';
        const ta = c.style.textAlign;
        if (ta && ta !== 'left') attrs += ` style="text-align:${ta}"`;
      }
      const t = tag.toLowerCase();
      out += tag === 'BR' ? '<br>' : `<${t}${attrs}>${clean(c)}</${t}>`;
    }
    return out;
  }

  const styleText = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');

  function gridFor(feId) {
    const i = styleText.indexOf('.' + feId + ' {');
    if (i < 0) return null;
    const chunk = styleText.slice(i, i + 3000);
    const rows = [...chunk.matchAll(/grid-template-rows:\s*repeat\((\d+),/g)].map((m) => +m[1]);
    const sf = chunk.match(/--row-height-scaling-factor:\s*([\d.]+)/);
    const gap = chunk.match(/row-gap:\s*([\d.]+)px/);
    return { mobileRows: rows[0], desktopRows: rows[1] ?? rows[0], scale: sf ? +sf[1] : 0.0215, gap: gap ? +gap[1] : 11 };
  }

  function areaFor(blockCls) {
    const j = styleText.indexOf('.' + blockCls + ' {');
    if (j < 0) return null;
    const chunk = styleText.slice(j, j + 800);
    const areas = [...chunk.matchAll(/grid-area:\s*([\d/\-\s]+);/g)].map((m) => m[1].trim());
    const zs = [...chunk.matchAll(/z-index:\s*(\d+)/g)].map((m) => +m[1]);
    return {
      desktop: areas[1] || areas[0] || null,
      mobile: areas[0] || null,
      z: zs[1] ?? zs[0] ?? 0,
      zMobile: zs[0] ?? 0,
    };
  }

  function block(fe) {
    const inner = fe.firstElementChild;
    const k = inner?.className || '';
    const feCls = [...fe.classList].find((c) => c.startsWith('fe-block-'));
    const b = { id: feCls?.replace('fe-block-', ''), area: areaFor(feCls) };
    // Blocks can sit at the top, middle or bottom of their grid area (the
    // .sqs-block is a flex column). Only recorded when it isn't the default.
    const jc = inner ? getComputedStyle(inner).justifyContent : '';
    if (/end/.test(jc)) b.valign = 'bottom';
    else if (/center/.test(jc)) b.valign = 'middle';
    if (/sqs-block-html/.test(k)) {
      b.type = 'text';
      const h = fe.querySelector('.sqs-html-content');
      b.html = h ? clean(h) : '';
    } else if (/sqs-block-code/.test(k)) {
      // The homepage's ● links are code blocks.
      b.type = 'text';
      b.code = true;
      b.html = clean(fe.querySelector('.sqs-block-content') || fe).replace(/\s*\n\s*/g, '');
    } else if (/sqs-block-image/.test(k)) {
      b.type = 'image';
      const img = fe.querySelector('img');
      b.src = abs(img?.dataset.src || img?.getAttribute('src'));
      b.alt = img?.alt || '';
      const cs = img ? getComputedStyle(img) : null;
      b.fit = cs?.objectFit;
      b.position = cs?.objectPosition;
      const a = fe.querySelector('a');
      if (a) b.href = a.getAttribute('href');
      const cap = fe.querySelector('.image-caption, figcaption');
      if (cap) b.caption = clean(cap);
    } else if (/sqs-block-button/.test(k)) {
      b.type = 'button';
      const a = fe.querySelector('a');
      b.text = a?.innerText.trim();
      b.href = a?.getAttribute('href');
      b.variant = (a?.className.match(/sqs-button-element--(\w+)/) || [])[1] || 'primary';
      b.align = getComputedStyle(fe.querySelector('.sqs-block-button-container') || fe).textAlign;
    } else if (/sqs-block-accordion/.test(k)) {
      b.type = 'accordion';
      b.items = [...fe.querySelectorAll('.accordion-item')].map((it) => ({
        title: it.querySelector('.accordion-item__title')?.innerText.trim(),
        html: clean(it.querySelector('.accordion-item__description') || it),
      }));
    } else if (/sqs-block-collectionlink/.test(k)) {
      b.type = 'link';
      const a = fe.querySelector('a');
      b.text = a?.innerText.trim();
      b.href = a?.getAttribute('href');
    } else if (/sqs-block-form|newsletter/.test(k)) {
      b.type = 'form';
      // The form's real definition is JSON embedded in the block. The rendered
      // inputs only show top-level fields (and need Squarespace's scripts to
      // render at all); the JSON also has the per-occasion follow-up questions.
      let def = null;
      for (const sc of fe.querySelectorAll('script[type="application/json"]')) {
        try {
          const j = JSON.parse(sc.textContent);
          if (Array.isArray(j.formFields)) def = j;
        } catch {
          /* not the form definition */
        }
      }
      if (def) {
        const html = (v) => {
          try {
            return JSON.parse(v)?.html ?? '';
          } catch {
            return typeof v === 'object' && v ? v.html || '' : v || '';
          }
        };
        const field = (f) => ({
          id: f.id,
          type: f.type,
          title: f.title,
          description: f.description || undefined,
          placeholder: f.placeholder || undefined,
          required: !!f.required,
          options: f.options || undefined,
          mailingList: f.mailingList || undefined,
          numFiles: f.numFiles || undefined,
          when: f.condition ? f.condition.value : undefined,
          followUps: f.followUpQuestions?.length ? f.followUpQuestions.map(field) : undefined,
        });
        b.schema = {
          name: def.formName,
          fields: def.formFields.map(field),
          submit: def.formSubmitButtonText,
          success: html(def.formSubmissionMessage),
          disclaimer: html(def.disclaimerMessage) || undefined,
        };
      } else {
        // Older/newsletter blocks without the JSON: fall back to what rendered.
        const f = fe.querySelector('form');
        const items = f ? [...f.querySelectorAll('.form-item, fieldset')].filter((el) => !el.parentElement.closest('.form-item, fieldset')) : [];
        b.fields = items.map((it) => ({
          title: (it.querySelector('legend, .title, label')?.innerText || '').replace(/\(required\)/, '').trim(),
          required: /required/.test(it.className) || /\(required\)/.test(it.innerText),
          inputs: [...it.querySelectorAll('input, select, textarea')].map((i) => ({
            tag: i.tagName.toLowerCase(),
            type: i.type,
            label: (i.closest('label')?.innerText || i.labels?.[0]?.innerText || '').replace(/\(required\)/, '').trim(),
            options: i.tagName === 'SELECT' ? [...i.options].map((o) => o.text.trim()) : undefined,
          })),
        }));
        b.submit = fe.querySelector('button[type=submit], input[type=submit], .form-submit-button')?.innerText.trim();
      }
    } else if (/sqs-block-gallery/.test(k)) {
      b.type = 'gallery';
      b.images = [...fe.querySelectorAll('img')].map((i) => ({ src: abs(i.dataset.src || i.src), alt: i.alt }));
    } else if (/sqs-block-socialaccountlinks|social/.test(k)) {
      b.type = 'social';
      b.links = [...fe.querySelectorAll('a')].map((a) => a.href);
    } else if (/sqs-block-spacer/.test(k)) {
      b.type = 'spacer';
    } else if (/sqs-block-horizontalrule/.test(k)) {
      b.type = 'line';
    } else if (/sqs-block-video/.test(k)) {
      b.type = 'video';
      b.src = fe.querySelector('video')?.src || fe.querySelector('iframe')?.src || null;
    } else {
      b.type = 'unknown';
      b.cls = k.slice(0, 120);
    }
    return b;
  }

  const selector = scope === 'footer' ? 'footer section.page-section' : 'main section.page-section, #sections > section.page-section';
  const sections = [...document.querySelectorAll(selector)].map((s) => {
    const fe = s.querySelector('.fluid-engine');
    const feId = fe ? [...fe.classList].find((c) => /^fe-[0-9a-f]{20,}$/.test(c)) : null;
    const bgImg = s.querySelector('.section-background img');
    const bgVid = s.querySelector('.section-background video');
    let cur = {};
    try {
      cur = JSON.parse(s.dataset.currentStyles || '{}');
    } catch {
      /* keep defaults */
    }
    return {
      id: s.dataset.sectionId,
      theme: s.dataset.sectionTheme,
      kind: fe ? 'grid' : s.querySelector('.product-list, .product-detail') ? 'commerce' : 'other',
      height: cur.sectionHeight,
      contentWidth: cur.contentWidth,
      verticalAlign: cur.verticalAlignment,
      bg: {
        color: getComputedStyle(s.querySelector('.section-background') || s).backgroundColor,
        image: abs(bgImg?.dataset.src || bgImg?.src),
        video: bgVid?.src || null,
        overlay: cur.imageOverlayOpacity,
      },
      grid: feId ? gridFor(feId) : null,
      blocks: fe ? [...fe.querySelectorAll(':scope > .fe-block')].map(block) : [],
    };
  });

  const nav = [...document.querySelectorAll('header .header-display-desktop .header-nav-item a')]
    .map((a) => ({ label: a.innerText.trim(), href: a.getAttribute('href') }))
    .filter((n) => n.label && !/cart/.test(n.href || ''));

  return {
    url: location.pathname,
    title: document.title,
    desc: document.querySelector('meta[name=description]')?.content || '',
    headerVisible: !!document.querySelector('header#header')?.offsetHeight,
    nav,
    sections,
  };
}

// Product descriptions arrive as Squarespace HTML in the store JSON; this
// cleans one string the same way page text is cleaned. Runs in the page.
export function cleanHtml(s) {
  const ALLOWED = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'A', 'STRONG', 'EM', 'B', 'I', 'BR', 'UL', 'OL', 'LI', 'S', 'U', 'BLOCKQUOTE']);
  const SKIP = new Set(['SCRIPT', 'STYLE']);
  function clean(node) {
    let out = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) {
        out += c.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;');
        continue;
      }
      if (c.nodeType !== 1 || SKIP.has(c.tagName)) continue;
      const tag = c.tagName;
      if (!ALLOWED.has(tag)) {
        out += clean(c);
        continue;
      }
      let attrs = '';
      if (tag === 'A') {
        const h = c.getAttribute('href');
        if (h) attrs += ` href="${h.replace(/"/g, '&quot;')}"`;
      }
      const t = tag.toLowerCase();
      out += tag === 'BR' ? '<br>' : `<${t}${attrs}>${clean(c)}</${t}>`;
    }
    return out;
  }
  const d = document.createElement('div');
  d.innerHTML = s || '';
  return clean(d).replace(/<p>\s*<\/p>/g, '');
}
