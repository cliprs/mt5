import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { HistoryDeal } from '../data/transactions';
import { AccountProfile, defaultAccounts } from '../data/accounts';
import { supabase } from '../lib/supabase';

const SELECTED_ACCOUNT_KEY = 'mt5_selected_id_final';
export const COMMISSION_PER_LOT = 7;
const CLOUD_ROW_ID = 'mt5_accounts_v2';

type EntryInput =
  | {
      kind: 'deposit' | 'withdraw';
      amount: number;
      timestamp: string;
    }
  | {
      kind: 'trade';
      symbol: string;
      side: 'buy' | 'sell';
      volume: number;
      openTime: string;
      closeTime: string;
      openPrice: number;
      closePrice: number;
    };

interface AccountsContextValue {
  accounts: AccountProfile[];
  selectedAccountId: string | null;
  selectedAccount: AccountProfile | null;
  selectAccount: (id: string) => void;
  addEntry: (accountId: string, payload: EntryInput) => Promise<void>;
  removeEntry: (accountId: string, ticketId: string) => Promise<boolean>;
  updateTradeEntry: (
    accountId: string,
    ticketId: string,
    payload: { volume: number; openPrice: number; closePrice: number; openTime: string; closeTime: string }
  ) => Promise<boolean>;
  updateAccountDetails: (accountId: string, payload: { name?: string; accountNo?: string; server?: string; logo?: string }) => Promise<void>;
  addAccount: (payload: { name: string; accountNo: string; server: string; broker?: string }) => Promise<string>;
  importTrades: (accountId: string, deals: HistoryDeal[]) => Promise<string[]>;
  setAccounts: React.Dispatch<React.SetStateAction<AccountProfile[]>>;
  isLoading: boolean;
}

const AccountsContext = createContext<AccountsContextValue | undefined>(undefined);

const parseMT5Date = (dateStr: string): Date | null => {
  if (!dateStr) return null;
  try {
    const [datePart, timePart = '00:00:00'] = dateStr.split(' ');
    const [year, month, day] = datePart.split('.').map(Number);
    const [hour, minute, second = 0] = timePart.split(':').map(Number);
    return new Date(year, month - 1, day, hour, minute, second);
  } catch (e) { return null; }
};

const normalizeDateString = (value: string) => {
  if (!value) return value;
  if (/^\d{4}\.\d{2}\.\d{2}\s\d{2}:\d{2}:\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const sortDeals = (history: HistoryDeal[]) => {
  return [...history].sort((a, b) => {
    const dateA = parseMT5Date(a.closeTime)?.getTime() ?? 0;
    const dateB = parseMT5Date(b.closeTime)?.getTime() ?? 0;
    return dateA - dateB;
  });
};

const sanitizeCloudAccounts = (raw: AccountProfile[]): AccountProfile[] =>
  raw.map((acc) => ({
    ...acc,
    history: acc.history.map((deal) => ({
      ...deal,
      symbol: deal.symbol === 'GOLD' ? 'XAUUSD' : deal.symbol,
    })),
  }));

const fetchCloudAccounts = async (): Promise<AccountProfile[] | null> => {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('data')
      .eq('id', CLOUD_ROW_ID)
      .single();

    if (!error && data?.data && Array.isArray(data.data) && data.data.length > 0) {
      return sanitizeCloudAccounts(data.data as AccountProfile[]);
    }
  } catch (e) {
    console.error('Supabase yükleme hatası:', e);
  }
  return null;
};

const saveCloudAccounts = async (accounts: AccountProfile[]) => {
  try {
    await supabase
      .from('app_settings')
      .upsert({ id: CLOUD_ROW_ID, data: accounts, updated_at: new Date() });
  } catch (e) {
    console.error('Supabase kayıt hatası:', e);
  }
};

export const AccountsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [accounts, setAccounts] = useState<AccountProfile[]>(defaultAccounts);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const hadCloudData = useRef(false);

  // 1. Sadece Supabase'den yükle (ilk açılış)
  useEffect(() => {
    const loadFromCloud = async () => {
      console.log('Supabase: Veri yükleniyor...');
      const cloudData = await fetchCloudAccounts();
      if (cloudData) {
        console.log('Supabase: Veri bulundu, senkronize ediliyor...');
        hadCloudData.current = true;
        setAccounts(cloudData);
      } else {
        console.log('Supabase: Veri bulunamadı veya hata oluştu, varsayılanlar kullanılıyor.');
        setAccounts(defaultAccounts);
      }
      setIsLoading(false);
    };
    loadFromCloud();
  }, []);

  useEffect(() => {
    if (!isLoading && accounts.length > 0) {
      const savedId = localStorage.getItem(SELECTED_ACCOUNT_KEY);
      if (savedId && accounts.some(acc => acc.id === savedId)) {
        setSelectedAccountId(savedId);
      } else {
        setSelectedAccountId(accounts[0].id);
      }
    }
  }, [isLoading, accounts]);

  const selectAccount = (id: string) => {
    setSelectedAccountId(id);
    localStorage.setItem(SELECTED_ACCOUNT_KEY, id);
  };

  // Her değişiklik önce buluttan EN GÜNCEL veriyi çeker, değişikliği onun üzerine
  // uygular ve geri kaydeder. Bu, uzun süre açık kalmış bir sekmenin elindeki eski
  // state'in, aradan geçen süredeki başka değişiklikleri (başka cihaz/sekme/API)
  // körlemesine ezmesini engeller.
  const mutateAccounts = async (
    mutator: (current: AccountProfile[]) => AccountProfile[]
  ): Promise<AccountProfile[]> => {
    const latest = await fetchCloudAccounts();
    // Bulutta veri varken okuma başarısız olursa yerel (muhtemelen eski) state ile
    // üzerine yazmak veri kaybettirir; bu durumda kaydı iptal et.
    if (!latest && hadCloudData.current) {
      throw new Error('Bulut verisi okunamadı, kayıt iptal edildi.');
    }
    if (latest) hadCloudData.current = true;
    const base = latest ?? accounts;
    const result = mutator(base);
    setAccounts(result);
    await saveCloudAccounts(result);
    return result;
  };

  const addEntry = async (accountId: string, payload: EntryInput) => {
    const ticketId = String(Date.now());
    await mutateAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== accountId) return acc;
        let newDeal: HistoryDeal;
        if (payload.kind === 'trade') {
          const pointDiff = payload.side === 'buy' ? payload.closePrice - payload.openPrice : payload.openPrice - payload.closePrice;
          const profit = pointDiff * payload.volume * 100;
          newDeal = {
            id: ticketId, symbol: payload.symbol === 'GOLD' ? 'XAUUSD' : payload.symbol, type: payload.side, volume: payload.volume,
            openTime: normalizeDateString(payload.openTime), closeTime: normalizeDateString(payload.closeTime),
            openPrice: payload.openPrice, closePrice: payload.closePrice,
            sl: 0, tp: 0, swap: 0, commission: Number((payload.volume * COMMISSION_PER_LOT).toFixed(2)) * -1,
            profit: Number(profit.toFixed(2))
          };
        } else {
          newDeal = {
            id: ticketId, symbol: payload.kind === 'deposit' ? 'Deposit' : 'Withdrawal',
            type: 'balance', volume: 0, openTime: normalizeDateString(payload.timestamp),
            closeTime: normalizeDateString(payload.timestamp), openPrice: 0, closePrice: 0,
            sl: 0, tp: 0, commission: 0, swap: 0, profit: payload.kind === 'deposit' ? Math.abs(payload.amount) : -Math.abs(payload.amount)
          };
        }
        return { ...acc, history: sortDeals([...acc.history, newDeal]) };
      })
    );
  };

  const updateTradeEntry = async (
    accountId: string,
    ticketId: string,
    payload: { volume: number; openPrice: number; closePrice: number; openTime: string; closeTime: string }
  ): Promise<boolean> => {
    let found = false;
    await mutateAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== accountId) return acc;
        const updatedHistory = acc.history.map((deal) => {
          if (deal.id !== ticketId || deal.type === 'balance') return deal;
          found = true;
          const pointDiff = deal.type === 'buy'
            ? payload.closePrice - payload.openPrice
            : payload.openPrice - payload.closePrice;
          const profit = pointDiff * payload.volume * 100;
          return {
            ...deal,
            volume: payload.volume,
            openPrice: payload.openPrice,
            closePrice: payload.closePrice,
            openTime: normalizeDateString(payload.openTime),
            closeTime: normalizeDateString(payload.closeTime),
            commission: Number((payload.volume * COMMISSION_PER_LOT).toFixed(2)) * -1,
            profit: Number(profit.toFixed(2)),
          };
        });
        return { ...acc, history: sortDeals(updatedHistory) };
      })
    );
    return found;
  };

  const removeEntry = async (accountId: string, ticketId: string): Promise<boolean> => {
    let found = false;
    await mutateAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== accountId) return acc;
        const filtered = acc.history.filter((d) => d.id !== ticketId);
        if (filtered.length !== acc.history.length) found = true;
        return { ...acc, history: filtered };
      })
    );
    return found;
  };

  const updateAccountDetails = async (id: string, data: { name?: string; accountNo?: string; server?: string; logo?: string }) => {
    await mutateAccounts((prev) => prev.map((acc) => (acc.id === id ? { ...acc, ...data } : acc)));
  };

  const addAccount = async (payload: { name: string; accountNo: string; server: string; broker?: string }) => {
    const newId = `account-${Date.now()}`;
    const newAccount: AccountProfile = {
      id: newId,
      name: payload.name,
      broker: payload.broker || payload.server,
      accountNo: payload.accountNo,
      server: payload.server,
      history: [],
    };
    await mutateAccounts((prev) => [...prev, newAccount]);
    selectAccount(newId);
    return newId;
  };

  // Hazır işlemleri (MT5 aktarımı) ekler; hesapta zaten olan ticket'ları atlar. Eklenen id'leri döner.
  const importTrades = async (accountId: string, deals: HistoryDeal[]): Promise<string[]> => {
    let added: string[] = [];
    await mutateAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== accountId) return acc;
        const existing = new Set(acc.history.map((d) => d.id));
        const fresh = deals.filter((d) => !existing.has(d.id));
        added = fresh.map((d) => d.id);
        return { ...acc, history: sortDeals([...acc.history, ...fresh]) };
      })
    );
    return added;
  };

  const selectedAccount = useMemo(() => accounts.find(a => a.id === selectedAccountId) || null, [accounts, selectedAccountId]);

  const value: AccountsContextValue = {
    accounts,
    selectedAccountId,
    selectedAccount,
    selectAccount,
    addEntry,
    removeEntry,
    updateTradeEntry,
    updateAccountDetails,
    addAccount,
    importTrades,
    setAccounts,
    isLoading,
  };

  return <AccountsContext.Provider value={value}>{children}</AccountsContext.Provider>;
};

export const useAccounts = () => {
  const c = useContext(AccountsContext);
  if (!c) throw new Error('useAccounts error');
  return c;
};
