import { defineStore } from 'pinia';
import { api } from '../api';

export const useSession = defineStore('session', {
  state: () => ({ user: null, needsSetup: false, setupTokenRequired: false, loaded: false }),
  getters: {
    isAdmin: (s) => s.user?.role === 'admin',
  },
  actions: {
    async refresh() {
      const s = await api.get('/auth/status');
      this.user = s.user;
      this.needsSetup = s.needsSetup;
      this.setupTokenRequired = s.setupTokenRequired;
      this.loaded = true;
    },
    async login(email, password) {
      const { user } = await api.post('/auth/login', { email, password });
      this.user = user;
    },
    async setup(payload) {
      const { user } = await api.post('/auth/setup', payload);
      this.user = user;
      this.needsSetup = false;
    },
    async logout() {
      await api.post('/auth/logout');
      this.user = null;
    },
  },
});
