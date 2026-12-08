import { defineStore } from 'pinia';
import { api } from '../api';
import { addDays, todayLocal, weekStart } from '../dates';

// One store for the schedule window, open/closed days and reschedule changes. The
// Schedule and Holidays views share it so a change made on one is reflected on
// the other without a refetch dance.
export const useSchedule = defineStore('schedule', {
  state: () => {
    const from = weekStart(todayLocal());
    return { from, to: addDays(from, 6 * 7 - 1), data: null, loading: false, error: '' };
  },
  actions: {
    async load(range) {
      if (range) Object.assign(this, range);
      this.loading = true;
      this.error = '';
      try {
        this.data = await api.get(`/schedule?from=${this.from}&to=${this.to}`);
      } catch (e) {
        this.error = e.message;
      } finally {
        this.loading = false;
      }
    },
    async setChange(entry, action, newDate = null) {
      await api.post('/schedule/changes', {
        email: entry.email,
        original_date: entry.originalDate,
        action,
        new_date: newDate,
      });
      await this.load();
    },
    async clearChange(entry) {
      if (entry.change) await api.del(`/schedule/changes/${entry.change.id}`);
      await this.load();
    },
    async patchChange(id, patch) {
      await api.patch(`/schedule/changes/${id}`, patch);
      await this.load();
    },
    async bulk(date, action, newDate) {
      const r = await api.post('/schedule/bulk', { date, action, new_date: newDate });
      await this.load();
      return r.updated;
    },
    // overrides: [{ date, status: 'closed' | 'open', label }]
    async setOverrides(overrides) {
      await api.post('/day-overrides', { overrides });
      await this.load();
    },
    async removeOverride(date) {
      await api.del(`/day-overrides/${date}`);
      await this.load();
    },
    async setClosedWeekdays(days) {
      await api.put('/settings', { closed_weekdays: [...days].sort() });
      await this.load();
    },
  },
});
