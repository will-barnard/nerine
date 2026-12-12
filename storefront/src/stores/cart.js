import { defineStore } from 'pinia';

// Cart lives in the browser. Prices here are for display only: checkout sends
// just sku/qty/fields and the server prices the order from the database.

const KEY = 'nerine.cart.v1';

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export const useCart = defineStore('cart', {
  state: () => ({ lines: load() }),
  getters: {
    count: (s) => s.lines.reduce((n, l) => n + l.qty, 0),
    subtotal: (s) => s.lines.reduce((n, l) => n + l.qty * l.price, 0),
  },
  actions: {
    persist() {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.lines));
      } catch {
        /* private mode etc. — cart still works for this visit */
      }
    },
    // Lines with different order details (gift note, delivery choice) stay
    // separate, since they're separate jobs for the shop.
    add(line) {
      const same = this.lines.find(
        (l) => l.sku === line.sku && JSON.stringify(l.fields) === JSON.stringify(line.fields)
      );
      if (same) same.qty += line.qty;
      else this.lines.push({ ...line, id: crypto.randomUUID?.() || String(Date.now() + Math.random()) });
      this.persist();
    },
    setQty(id, qty) {
      const l = this.lines.find((x) => x.id === id);
      if (!l) return;
      if (qty <= 0) this.lines = this.lines.filter((x) => x.id !== id);
      else l.qty = qty;
      this.persist();
    },
    clear() {
      this.lines = [];
      this.persist();
    },
    remove(id) {
      this.lines = this.lines.filter((x) => x.id !== id);
      this.persist();
    },
  },
});
