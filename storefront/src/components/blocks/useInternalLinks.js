import { useRouter } from 'vue-router';

// Rich text from Squarespace contains plain <a href="/about"> links. Route
// same-site ones through vue-router so navigation doesn't reload the app.
export function useInternalLinks() {
  const router = useRouter();
  return (e) => {
    const a = e.target.closest?.('a');
    if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const href = a.getAttribute('href') || '';
    if (/^(https?:|mailto:|tel:|#)/.test(href)) {
      // Absolute links to the shop's own domain are internal too.
      const m = href.match(/^https?:\/\/(www\.)?nerinefloral\.com(\/[^#]*)?/);
      if (!m) return;
      e.preventDefault();
      router.push(m[2] || '/');
      return;
    }
    e.preventDefault();
    router.push(href.startsWith('/') ? href : `/${href}`);
  };
}
