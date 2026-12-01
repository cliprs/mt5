import { supabase } from './supabase';

// Gerçek MT5'teki robotun (mt5-robot/MT5Aktarici.mq5) gönderdiği kapanmış işlem
export interface InboxDeal {
  ticket: string;
  symbol: string;
  type: 'buy' | 'sell';
  volume: number;
  open_time: string;
  close_time: string;
  open_price: number;
  close_price: number;
  commission: number;
  swap: number;
  profit: number;
  hidden: boolean;
  imported_at: string | null;
}

export const fetchInbox = async (): Promise<InboxDeal[]> => {
  const { data, error } = await supabase
    .from('mt5_inbox')
    .select('ticket,symbol,type,volume,open_time,close_time,open_price,close_price,commission,swap,profit,hidden,imported_at')
    .order('close_time', { ascending: false })
    .limit(1000);
  if (error) throw error;
  return (data ?? []) as InboxDeal[];
};

export const markInboxImported = async (tickets: string[], accountId: string) => {
  const { error } = await supabase.rpc('mt5_mark_imported', { p_tickets: tickets, p_account_id: accountId });
  if (error) throw error;
};

export const setInboxHidden = async (tickets: string[], hidden: boolean) => {
  const { error } = await supabase.rpc('mt5_set_hidden', { p_tickets: tickets, p_hidden: hidden });
  if (error) throw error;
};
