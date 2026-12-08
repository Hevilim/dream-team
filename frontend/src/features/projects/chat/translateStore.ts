import { create } from 'zustand';

/** Messages whose translation is shown (UI state only; the texts live in the query cache). */
interface TranslateState {
  open: Record<string, true>;
  toggle: (messageId: string) => void;
  close: (messageId: string) => void;
}

export const useTranslateStore = create<TranslateState>((set) => ({
  open: {},
  toggle: (id) =>
    set((s) => {
      const open = { ...s.open };
      if (open[id]) delete open[id];
      else open[id] = true;
      return { open };
    }),
  close: (id) =>
    set((s) => {
      if (!s.open[id]) return s;
      const open = { ...s.open };
      delete open[id];
      return { open };
    }),
}));
