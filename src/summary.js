'use strict';

const MARKER = '🔊 Summary:';

/** Remove markdown so the text reads naturally when spoken. */
function stripMarkdown(md) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')            // fenced code
    .replace(/`([^`]*)`/g, '$1')                // inline code
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')      // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')    // links -> label
    .replace(/https?:\/\/\S+/g, ' ')            // bare URLs
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')         // headings
    .replace(/^\s*[-*+]\s+/gm, '')              // bullets
    .replace(/^\s*\d+\.\s+/gm, '')              // numbered lists
    .replace(/^\s*>\s?/gm, '')                  // quotes
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ') // table separator rows
    .replace(/\|/g, ', ')                       // table cells
    .replace(/(\*\*|__|\*|_|~~)(.+?)\1/g, '$2') // emphasis
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cut at the last sentence end before maxChars. */
function truncate(text, maxChars) {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > maxChars / 2 ? cut.slice(0, end + 1) : cut + '…';
}

/**
 * The part of an assistant reply that should be spoken: the text after the
 * last summary marker, or the last paragraph if the marker is missing.
 */
function extractSpoken(reply, maxChars = 1500) {
  if (!reply) return '';
  const i = reply.lastIndexOf(MARKER);
  let part;
  if (i >= 0) {
    part = reply.slice(i + MARKER.length);
  } else {
    const paragraphs = reply.replace(/```[\s\S]*?```/g, '').split(/\n\s*\n/).filter((p) => p.trim());
    part = paragraphs[paragraphs.length - 1] || '';
  }
  return truncate(stripMarkdown(part), maxChars);
}

module.exports = { MARKER, stripMarkdown, extractSpoken };
