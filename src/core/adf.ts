/** Minimal Atlassian Document Format helpers: flatten ADF to text and build simple ADF documents. */

export interface AdfNode {
  version?: number;
  type: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

const BLOCK = new Set([
  'paragraph', 'heading', 'blockquote', 'codeBlock', 'tableRow', 'panel', 'rule', 'mediaSingle',
]);

/** Converts an ADF document (or a plain string) to plain text with line breaks between blocks. */
export function adfToText(doc: unknown): string {
  if (doc == null) return '';
  if (typeof doc === 'string') return doc;
  const out: string[] = [];
  const walk = (node: AdfNode) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'text' && typeof node.text === 'string') out.push(node.text);
    else if (node.type === 'hardBreak') out.push('\n');
    else if (node.type === 'mention') out.push(String(node.attrs?.text ?? ''));
    else if (node.type === 'inlineCard') out.push(String(node.attrs?.url ?? ''));
    if (Array.isArray(node.content)) {
      node.content.forEach((child, i) => {
        walk(child);
        if (node.type === 'tableRow' && i < node.content!.length - 1) out.push(' | ');
      });
    }
    if (BLOCK.has(node.type)) out.push('\n');
  };
  walk(doc as AdfNode);
  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}

/** Builds an ADF document from paragraphs; lines starting with "- " become a bullet list. */
export function textToAdf(text: string): AdfNode {
  const content: AdfNode[] = [];
  let bullets: AdfNode[] = [];
  const flush = () => {
    if (bullets.length) content.push({ type: 'bulletList', content: bullets });
    bullets = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (line.startsWith('- ')) {
      bullets.push({ type: 'listItem', content: [para(line.slice(2))] });
      continue;
    }
    flush();
    if (line.trim() === '') continue;
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      content.push({ type: 'heading', attrs: { level: heading[1].length + 2 }, content: [{ type: 'text', text: heading[2] }] });
    } else {
      content.push(para(line));
    }
  }
  flush();
  return { version: 1, type: 'doc', content };
}

function para(text: string): AdfNode {
  return { type: 'paragraph', content: text ? [{ type: 'text', text }] : [] };
}
