// Minimal XML DOM for Node conversion tests. Supports the selectors used by
// the converter: tag, tag[attr="value"], parent > child, :scope > child, *.

function localName(name) {
  const text = String(name || '');
  const colon = text.indexOf(':');
  return colon >= 0 ? text.slice(colon + 1) : text;
}

class XmlText {
  constructor(value) {
    this.nodeType = 3;
    this.nodeValue = String(value);
    this.parentNode = null;
  }
}

class XmlElement {
  constructor(name, ownerDocument) {
    this.nodeType = 1;
    this.nodeName = name;
    this.tagName = name;
    this.localName = localName(name);
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.attributesMap = new Map();
    this.childNodes = [];
  }

  get children() {
    return this.childNodes.filter(node => node.nodeType === 1);
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  getAttribute(name) {
    if (this.attributesMap.has(name)) return this.attributesMap.get(name);
    const wanted = localName(name);
    for (const [key, value] of this.attributesMap.entries()) {
      if (localName(key) === wanted) return value;
    }
    return null;
  }

  setAttribute(name, value) {
    this.attributesMap.set(name, String(value));
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    return selectAll(this, selector, false);
  }
}

class XmlDocument {
  constructor() {
    this.nodeType = 9;
    this.documentElement = null;
    this.childNodes = [];
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    return this.documentElement ? selectAll(this.documentElement, selector, true) : [];
  }
}

function parseSimpleSelector(part) {
  const text = part.trim();
  if (text === '*') return { tag: '*', attr: null, scope: false };
  const scope = text.startsWith(':scope');
  const rest = scope ? text.slice(':scope'.length).trim() : text;
  const match = rest.match(/^([^\s\[]+)?(?:\[([^=\]]+)="([^"]*)"\])?$/);
  if (!match) {
    throw new Error(`Unsupported selector: ${part}`);
  }
  return {
    tag: match[1] || '*',
    attr: match[2] ? { name: match[2], value: match[3] } : null,
    scope,
  };
}

function matches(node, simple) {
  if (!node || node.nodeType !== 1) return false;
  if (simple.tag !== '*' && node.localName !== localName(simple.tag) && node.nodeName !== simple.tag) {
    return false;
  }
  if (simple.attr && node.getAttribute(simple.attr.name) !== simple.attr.value) {
    return false;
  }
  return true;
}

function descendants(node, includeSelf) {
  const out = [];
  const walk = (current, self) => {
    if (self && current.nodeType === 1) out.push(current);
    for (const child of current.childNodes || []) {
      if (child.nodeType === 1) walk(child, true);
    }
  };
  walk(node, includeSelf);
  return out;
}

function selectAll(root, selector, includeRoot) {
  const raw = String(selector || '').trim();
  if (!raw) return [];

  const tokens = raw.split(/\s+/).filter(Boolean);
  const steps = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === '>') {
      if (!steps.length) throw new Error(`Unsupported selector: ${selector}`);
      steps[steps.length - 1].child = true;
      continue;
    }
    const child = tokens[i].startsWith('>');
    const part = child ? tokens[i].slice(1) : tokens[i];
    if (child && steps.length) steps[steps.length - 1].child = true;
    steps.push({ ...parseSimpleSelector(part), child: false });
  }

  let current = includeRoot ? descendants(root, true) : descendants(root, false);
  if (steps[0]?.scope) {
    current = root.children.slice();
    steps.shift();
  }

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const next = [];
    const seen = new Set();
    for (const node of current) {
      const pool = step.child || (i > 0 && steps[i - 1].child)
        ? node.children
        : descendants(node, i === 0 && includeRoot);
      const candidates = i === 0 && !step.child && !steps[0].scope
        ? current
        : pool;
      for (const candidate of candidates) {
        if (matches(candidate, step) && !seen.has(candidate)) {
          seen.add(candidate);
          next.push(candidate);
        }
      }
    }
    current = next;
  }

  return current;
}

function decodeEntities(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseXmlDocument(xml) {
  const doc = new XmlDocument();
  const source = String(xml || '');
  let i = 0;

  const skipWs = () => {
    while (i < source.length && /\s/.test(source[i])) i++;
  };

  const parseAttributes = (element) => {
    while (i < source.length) {
      skipWs();
      if (source[i] === '/' || source[i] === '>') return;
      const start = i;
      while (i < source.length && !/[\s=/>]/.test(source[i])) i++;
      const name = source.slice(start, i);
      skipWs();
      if (source[i] !== '=') {
        element.setAttribute(name, name);
        continue;
      }
      i++;
      skipWs();
      const quote = source[i];
      if (quote !== '"' && quote !== "'") {
        throw new Error('Invalid XML attribute');
      }
      i++;
      const valueStart = i;
      while (i < source.length && source[i] !== quote) i++;
      element.setAttribute(name, decodeEntities(source.slice(valueStart, i)));
      i++;
    }
  };

  const parseNode = (parent) => {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      i = end < 0 ? source.length : end + 3;
      return;
    }
    if (source.startsWith('<?', i)) {
      const end = source.indexOf('?>', i + 2);
      i = end < 0 ? source.length : end + 2;
      return;
    }
    if (source.startsWith('<![CDATA[', i)) {
      const end = source.indexOf(']]>', i + 9);
      const text = source.slice(i + 9, end < 0 ? source.length : end);
      const node = new XmlText(text);
      node.parentNode = parent;
      parent.childNodes.push(node);
      i = end < 0 ? source.length : end + 3;
      return;
    }
    if (source[i] !== '<') {
      const start = i;
      while (i < source.length && source[i] !== '<') i++;
      const node = new XmlText(decodeEntities(source.slice(start, i)));
      node.parentNode = parent;
      parent.childNodes.push(node);
      return;
    }
    if (source.startsWith('</', i)) return;

    i++;
    const nameStart = i;
    while (i < source.length && !/[\s/>]/.test(source[i])) i++;
    const element = new XmlElement(source.slice(nameStart, i), doc);
    element.parentNode = parent;
    parent.childNodes.push(element);
    parseAttributes(element);
    skipWs();
    if (source[i] === '/') {
      i += source[i + 1] === '>' ? 2 : 1;
      return;
    }
    if (source[i] === '>') i++;
    while (i < source.length && !source.startsWith('</', i)) {
      parseNode(element);
    }
    if (source.startsWith('</', i)) {
      const end = source.indexOf('>', i);
      i = end < 0 ? source.length : end + 1;
    }
  };

  while (i < source.length) {
    skipWs();
    if (i >= source.length) break;
    parseNode(doc);
    if (!doc.documentElement) {
      doc.documentElement = doc.childNodes.find(node => node.nodeType === 1) || null;
    }
  }

  return doc;
}

function serializeXmlNode(node) {
  if (!node) return '';
  if (node.nodeType === 3) {
    return String(node.nodeValue)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  if (node.nodeType === 9) {
    return node.childNodes.map(serializeXmlNode).join('');
  }
  const attrs = Array.from(node.attributesMap.entries())
    .map(([key, value]) => ` ${key}="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)
    .join('');
  if (!node.childNodes.length) return `<${node.nodeName}${attrs}/>`;
  return `<${node.nodeName}${attrs}>${node.childNodes.map(serializeXmlNode).join('')}</${node.nodeName}>`;
}

class DOMParser {
  parseFromString(xml) {
    return parseXmlDocument(xml);
  }
}

class XMLSerializer {
  serializeToString(node) {
    return serializeXmlNode(node);
  }
}

module.exports = {
  DOMParser,
  XMLSerializer,
};
