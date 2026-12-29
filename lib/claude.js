export function claude({ key, model, url = 'https://api.anthropic.com/v1/messages' }) {
  return {
    ready: Boolean(key),
    async ask({ system, prompt, maxTokens = 1500 }) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(90000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Claude could not answer: ${data.error?.message ?? res.status}`);
      const text = (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (!text) throw new Error('Claude sent back an empty answer.');
      if (data.stop_reason === 'max_tokens') return `${text}\n\n(The answer was cut off here.)`;
      return text;
    },
  };
}

export function jsonFrom(text) {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('Claude did not send back a kit. Try again.');
  return JSON.parse(text.slice(a, b + 1));
}
