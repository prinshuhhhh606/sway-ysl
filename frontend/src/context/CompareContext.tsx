import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'swayysl_compare_ids';
const MAX_COMPARE = 4;

interface CompareContextValue {
  compareIds: string[];
  addToCompare: (id: string) => { added: boolean; message?: string };
  removeFromCompare: (id: string) => void;
  toggleCompare: (id: string) => { added: boolean; message?: string };
  clearCompare: () => void;
  isCompared: (id: string) => boolean;
}

const CompareContext = createContext<CompareContextValue | undefined>(undefined);

export function CompareProvider({ children }: { children: ReactNode }) {
  const [compareIds, setCompareIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.isArray(parsed) ? parsed.slice(0, MAX_COMPARE) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compareIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [compareIds]);

  const addToCompare = (id: string) => {
    if (compareIds.includes(id)) return { added: true };
    if (compareIds.length >= MAX_COMPARE) {
      return { added: false, message: `You can compare at most ${MAX_COMPARE} products at once.` };
    }
    setCompareIds((prev) => [...prev, id]);
    return { added: true };
  };

  const removeFromCompare = (id: string) => {
    setCompareIds((prev) => prev.filter((item) => item !== id));
  };

  const toggleCompare = (id: string) => {
    if (compareIds.includes(id)) {
      removeFromCompare(id);
      return { added: false };
    }
    return addToCompare(id);
  };

  const clearCompare = () => setCompareIds([]);
  const isCompared = (id: string) => compareIds.includes(id);

  return (
    <CompareContext.Provider
      value={{
        compareIds,
        addToCompare,
        removeFromCompare,
        toggleCompare,
        clearCompare,
        isCompared,
      }}
    >
      {children}
    </CompareContext.Provider>
  );
}

export function useCompare() {
  const ctx = useContext(CompareContext);
  if (!ctx) throw new Error('useCompare must be used inside CompareProvider');
  return ctx;
}
