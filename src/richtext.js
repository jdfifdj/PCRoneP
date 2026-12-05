'use strict';

/**
 * 建议文本的富文本工具。
 *
 * 后台编辑器只允许少量行内格式：加粗、下划线、删除线、文字颜色和换行。
 * 存储前统一清洗成受控 HTML（b/strong、u、s、span[style=color]、br），
 * 同时维护一份纯文本用于搜索、列表摘要和 title 属性。
 */

const TAG_ALIASES = {
  b: 'strong',
  strong: 'strong',
  u: 'u',
  s: 's',
  strike: 's',
  del: 's'
};

const BLOCK_TAGS = new Set(['div', 'p']);
const MAX_HTML_LENGTH = 20000;
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB_RE = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i;

function escapeHtml(value) {
  // 保留已知实体，保证 sanitize 可以重复执行而不产生 &amp;lt; 这类二次转义
  return String(value == null ? '' : value)
    .replace(/&(?!(?:amp|lt|gt|quot|#39|#x27);)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** 颜色只接受 #rgb / #rrggbb / rgb(r,g,b)，其余一律丢弃 */
function normalizeColor(value) {
  const color = String(value == null ? '' : value).trim();
  if (!color) return '';
  if (HEX_RE.test(color)) return color.toLowerCase();

  const match = RGB_RE.exec(color);
  if (!match) return '';
  const channels = match.slice(1).map((part) => Number(part));
  if (channels.some((part) => part > 255)) return '';
  return 'rgb(' + channels.join(', ') + ')';
}

function readColor(attrs) {
  const style = /style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs || '');
  if (style) {
    const value = style[1] || style[2] || style[3] || '';
    const color = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(value);
    if (color) return normalizeColor(color[1]);
  }
  const attr = /\bcolor\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs || '');
  if (attr) return normalizeColor(attr[1] || attr[2] || attr[3] || '');
  return '';
}

function textToHtml(value) {
  return escapeHtml(value).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');
}

function tidy(html) {
  return html
    .replace(/(?:<br>){3,}/g, '<br><br>')
    .replace(/^(?:<br>)+/, '')
    .replace(/(?:<br>)+$/, '');
}

/** 把任意 HTML 清洗成受控的行内格式；不认识的标签直接丢弃，文字保留并转义。 */
function sanitizeAdviceHtml(input) {
  const source = String(input == null ? '' : input).slice(0, MAX_HTML_LENGTH);
  if (!source) return '';

  let out = '';
  let index = 0;
  const tags = [];
  const pattern = /<[^>]*>/g;
  let match;

  while ((match = pattern.exec(source)) !== null) {
    out += textToHtml(source.slice(index, match.index));
    index = pattern.lastIndex;

    const raw = match[0];
    if (raw.startsWith('<!') || raw.startsWith('<?')) continue;

    const parsed = /^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>$/.exec(raw);
    if (!parsed) {
      out += escapeHtml(raw);
      continue;
    }

    const closing = parsed[1] === '/';
    const name = parsed[2].toLowerCase();
    const attrs = parsed[3];

    if (closing) {
      if (name === 'br' || BLOCK_TAGS.has(name)) continue;
      const top = tags[tags.length - 1];
      if (top && top.name === name) {
        tags.pop();
        if (top.emitted) out += '</' + top.tag + '>';
      }
      continue;
    }

    if (name === 'br') {
      out += '<br>';
      continue;
    }

    if (BLOCK_TAGS.has(name)) {
      if (out && !out.endsWith('<br>')) out += '<br>';
      continue;
    }

    if (name === 'span' || name === 'font') {
      const color = readColor(attrs);
      if (color) {
        out += '<span style="color:' + color + '">';
        tags.push({ name, tag: 'span', emitted: true });
      } else {
        tags.push({ name, tag: 'span', emitted: false });
      }
      continue;
    }

    const alias = TAG_ALIASES[name];
    if (!alias) continue;
    out += '<' + alias + '>';
    tags.push({ name, tag: alias, emitted: true });
  }

  out += textToHtml(source.slice(index));

  while (tags.length) {
    const top = tags.pop();
    if (top.emitted) out += '</' + top.tag + '>';
  }

  return tidy(out);
}

/** 纯文本 -> 受控 HTML（保留换行） */
function adviceHtmlFromPlain(value) {
  const text = String(value == null ? '' : value);
  if (!text) return '';
  return tidy(textToHtml(text));
}

/** 受控 HTML -> 纯文本（用于搜索、列表摘要、title） */
function advicePlainFromHtml(value) {
  const html = String(value == null ? '' : value);
  if (!html) return '';
  const text = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ');
  return decodeHtml(text).replace(/\u00a0/g, ' ');
}

/**
 * 把建议里的「抽卡建议：」「开专建议：」包成蓝色加粗标签。
 * 只处理标签之外的文本，不会破坏已存储的颜色 span。
 */
function decorateAdviceLabel(html, label) {
  const source = String(html == null ? '' : html);
  if (!source) return { html: '', found: false };

  let found = false;
  const pattern = new RegExp(String(label) + '[：:]', 'g');
  const decorated = source
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (!part || part.startsWith('<')) return part;
      return part.replace(pattern, (matched) => {
        found = true;
        return '<span class="advice-label">' + matched + '</span>';
      });
    })
    .join('');

  return { html: decorated, found };
}

module.exports = {
  escapeHtml,
  normalizeColor,
  sanitizeAdviceHtml,
  adviceHtmlFromPlain,
  advicePlainFromHtml,
  decorateAdviceLabel
};
