import React, { useEffect, useMemo, useState } from 'react';
import { IoRefresh, IoEyeOffOutline, IoEyeOutline } from 'react-icons/io5';
import { useAccounts, COMMISSION_PER_LOT } from '../context/AccountsContext';
import { HistoryDeal } from '../data/transactions';
import { InboxDeal, fetchInbox, markInboxImported, setInboxHidden } from '../lib/mt5Inbox';
import { getDisplaySymbol } from '../utils/symbol';

const round2 = (v: number) => Math.round(v * 100) / 100;
const sanitizeLot = (v: string) => v.replace(',', '.').replace(/[^0-9.]/g, '');
const formatMoney = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyColor = (v: number) => (v >= 0 ? 'text-mt5-blue' : 'text-mt5-red');
const formatPrice =(v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 5, useGrouping: false });

// Gerçek işlemi bizim lotumuza göre ölçekler: kâr/zarar ve swap lot oranında, komisyon bizim kuralla.
const toHistoryDeal = (d: InboxDeal, lot: number): HistoryDeal => {
  const ratio = lot / d.volume;
  return {
    id: d.ticket,
    symbol: d.symbol === 'GOLD' ? 'XAUUSD' : d.symbol,
    type: d.type,
    volume: lot,
    openTime: d.open_time,
    closeTime: d.close_time,
    openPrice: d.open_price,
    closePrice: d.close_price,
    sl: 0,
    tp: 0,
    commission: Number((lot * COMMISSION_PER_LOT).toFixed(2)) * -1,
    swap: round2(d.swap * ratio),
    profit: round2(d.profit * ratio),
  };
};

const netOf = (h: HistoryDeal) => h.profit + h.commission + h.swap;

const Mt5ImportSheet: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { selectedAccount, importTrades } = useAccounts();
  const [deals, setDeals] = useState<InboxDeal[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [defaultLot, setDefaultLot] = useState('');
  const [lots, setLots] = useState<Record<string, string>>({});
  const [showHidden, setShowHidden] = useState(false);

  const load = async () => {
    setIsLoading(true);
    try {
      setDeals(await fetchInbox());
    } catch (e) {
      setMessage('Hata: İşlemler yüklenemedi.');
    }
    setIsLoading(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSelected(new Set());
    setLots({});
    setMessage('');
    setShowHidden(false);
    load();
  }, [isOpen]);

  const existingIds = useMemo(() => new Set(selectedAccount?.history.map((d) => d.id) ?? []), [selectedAccount]);
  const visible = useMemo(() => deals.filter((d) => d.hidden === showHidden), [deals, showHidden]);
  const groups = useMemo(() => {
    const map = new Map<string, InboxDeal[]>();
    visible.forEach((d) => {
      const day = d.close_time.slice(0, 10);
      if (!map.has(day)) map.set(day, []);
      map.get(day)!.push(d);
    });
    return Array.from(map.entries());
  }, [visible]);

  const lotFor = (ticket: string) => Number(lots[ticket] || defaultLot);
  // Daha önce aktarılmış ya da hedef hesapta zaten olan işlemler soluk gösterilir ve seçilemez
  const isDone = (d: InboxDeal) => Boolean(d.imported_at) || existingIds.has(d.ticket);
  const isSelectable = (d: InboxDeal) => !isDone(d);
  const chosen = visible.filter((d) => selected.has(d.ticket));
  const missingLot = chosen.some((d) => !(lotFor(d.ticket) > 0));
  const totalNet = missingLot ? 0 : chosen.reduce((sum, d) => sum + netOf(toHistoryDeal(d, lotFor(d.ticket))), 0);

  const setChecked = (tickets: string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      tickets.forEach((t) => (on ? next.add(t) : next.delete(t)));
      return next;
    });
  };

  const handleLotChange = (ticket: string, value: string) => {
    setLots((prev) => ({ ...prev, [ticket]: sanitizeLot(value) }));
    if (value) setChecked([ticket], true);
  };

  const handleImport = async () => {
    if (!selectedAccount || chosen.length === 0 || missingLot) return;
    setIsBusy(true);
    try {
      const tickets = chosen.map((d) => d.ticket);
      const added = await importTrades(selectedAccount.id, chosen.map((d) => toHistoryDeal(d, lotFor(d.ticket))));
      await markInboxImported(tickets, selectedAccount.id);
      const now = new Date().toISOString();
      setDeals((prev) => prev.map((d) => (tickets.includes(d.ticket) ? { ...d, imported_at: now } : d)));
      setSelected(new Set());
      const skipped = tickets.length - added.length;
      setMessage(`${added.length} işlem aktarıldı.${skipped > 0 ? ` ${skipped} işlem zaten vardı.` : ''}`);
    } catch (e) {
      setMessage('Hata: Aktarım yapılamadı. Mevcut kayıtlara dokunulmadı.');
    }
    setIsBusy(false);
  };

  const handleHide = async () => {
    if (chosen.length === 0) return;
    setIsBusy(true);
    try {
      const tickets = chosen.map((d) => d.ticket);
      await setInboxHidden(tickets, !showHidden);
      setDeals((prev) => prev.map((d) => (tickets.includes(d.ticket) ? { ...d, hidden: !showHidden } : d)));
      setSelected(new Set());
      setMessage(showHidden ? `${tickets.length} işlem listeye geri alındı.` : `${tickets.length} işlem gizlendi.`);
    } catch (e) {
      setMessage('Hata: İşlem yapılamadı.');
    }
    setIsBusy(false);
  };

  const selectableVisible = visible.filter(isSelectable).map((d) => d.ticket);
  const allSelected = selectableVisible.length > 0 && selectableVisible.every((t) => selected.has(t));

  return (
    <>
      <div
        className={`fixed inset-0 bg-black/60 z-[140] transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
      />
      <div
        className={`fixed bottom-0 inset-x-0 z-[150] mx-auto w-full sm:max-w-2xl bg-white rounded-t-3xl shadow-2xl overflow-hidden flex flex-col h-[92vh] transform transition-transform duration-300 ease-out ${
          isOpen ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-gray-300" />
        </div>
        <div className="bg-gray-50 px-5 py-3 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-black">MT5'ten İşlem Aktar</h2>
            <p className="text-[11px] text-gray-500 font-semibold truncate">
              Hedef: {selectedAccount ? `${selectedAccount.name} • ${selectedAccount.accountNo}` : 'Hesap seçilmedi'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={load} disabled={isLoading} className="w-8 h-8 flex items-center justify-center bg-gray-200 rounded-full text-gray-600">
              <IoRefresh size={16} className={isLoading ? 'animate-spin' : ''} />
            </button>
            <button onClick={onClose} className="w-8 h-8 flex items-center justify-center bg-gray-200 rounded-full text-gray-600">✕</button>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-gray-100 space-y-2 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-gray-500 uppercase whitespace-nowrap">Varsayılan lot</span>
            <input
              className="w-20 rounded-xl bg-gray-100 px-3 py-2 text-[13px] font-bold outline-none"
              value={defaultLot}
              onChange={(e) => setDefaultLot(sanitizeLot(e.target.value))}
              placeholder="0.10"
              inputMode="decimal"
            />
            <span className="text-[10px] text-gray-400 leading-tight">Satıra ayrı lot girersen o kullanılır.</span>
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setChecked(selectableVisible, !allSelected)}
              className="text-[12px] font-bold text-blue-600"
            >
              {allSelected ? 'Seçimi temizle' : 'Tümünü seç'}
            </button>
            <button
              type="button"
              onClick={() => { setShowHidden((v) => !v); setSelected(new Set()); }}
              className="flex items-center gap-1 text-[12px] font-bold text-gray-500"
            >
              {showHidden ? <IoEyeOutline size={14} /> : <IoEyeOffOutline size={14} />}
              {showHidden ? 'Bekleyenlere dön' : 'Gizlenenler'}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y">
          {isLoading && deals.length === 0 && <p className="text-center text-[13px] text-gray-400 py-10">Yükleniyor...</p>}
          {!isLoading && visible.length === 0 && (
            <p className="text-center text-[13px] text-gray-400 py-10">
              {showHidden ? 'Gizlenen işlem yok.' : 'Aktarılmayı bekleyen işlem yok.'}
            </p>
          )}
          {groups.map(([day, items]) => {
            const dayTickets = items.filter(isSelectable).map((d) => d.ticket);
            const dayAll = dayTickets.length > 0 && dayTickets.every((t) => selected.has(t));
            return (
              <div key={day}>
                <div className="sticky top-0 z-10 bg-gray-100 px-5 py-1.5 flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-blue-600"
                    checked={dayAll}
                    disabled={dayTickets.length === 0}
                    onChange={() => setChecked(dayTickets, !dayAll)}
                  />
                  <span className="text-[12px] font-bold text-gray-600">{day}</span>
                  <span className="text-[11px] text-gray-400">{items.length} işlem</span>
                </div>
                {items.map((d) => {
                  const done = isDone(d);
                  const isChecked = selected.has(d.ticket);
                  const lot = lotFor(d.ticket);
                  const net = lot > 0 ? netOf(toHistoryDeal(d, lot)) : null;
                  const symbol = getDisplaySymbol(d.symbol === 'GOLD' ? 'XAUUSD' : d.symbol, selectedAccount);
                  return (
                    <div key={d.ticket} className={`flex items-center gap-3 px-5 py-2.5 border-b border-gray-50 ${done ? 'opacity-40 grayscale bg-gray-50' : ''}`}>
                      <div
                        className={`flex items-center gap-3 flex-1 min-w-0 ${done ? '' : 'cursor-pointer'}`}
                        onClick={() => !done && setChecked([d.ticket], !isChecked)}
                      >
                        <input type="checkbox" className="w-4 h-4 accent-blue-600 shrink-0" checked={isChecked} disabled={done} readOnly />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[13px] font-bold">
                            <span className="text-black">{symbol},</span>
                            <span className={d.type === 'buy' ? 'text-mt5-blue' : 'text-mt5-red'}>{d.type}</span>
                            <span className="text-[11px] text-gray-400 font-medium">#{d.ticket}</span>
                          </div>
                          <div className="text-[11px] text-gray-500">
                            {formatPrice(d.open_price)} → {formatPrice(d.close_price)}
                          </div>
                          <div className="text-[11px] text-gray-500">
                            {d.open_time} → {d.close_time.slice(0, 10) === d.open_time.slice(0, 10) ? d.close_time.slice(11) : d.close_time}
                          </div>
                          <div className="text-[10px] text-gray-400">
                            Gerçek: {d.volume} lot, <span className={`font-semibold ${moneyColor(d.profit)}`}>{formatMoney(d.profit)}</span> $
                          </div>
                        </div>
                      </div>
                      {done ? (
                        <span className="text-[10px] font-bold text-gray-500 bg-gray-200 rounded-full px-2 py-1 shrink-0">Aktarıldı</span>
                      ) : (
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <input
                            className="w-16 rounded-lg bg-gray-100 px-2 py-1.5 text-[12px] font-bold text-right outline-none"
                            value={lots[d.ticket] ?? ''}
                            onChange={(e) => handleLotChange(d.ticket, e.target.value)}
                            placeholder={defaultLot || 'lot'}
                            inputMode="decimal"
                          />
                          {net !== null ? (
                            <span className="text-[13px] font-bold text-gray-500">
                              <span className={moneyColor(net)}>{formatMoney(net)}</span> $
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-400">lot girin</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="border-t border-gray-100 px-5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] space-y-2 shrink-0 bg-white">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-gray-500 font-semibold">{chosen.length} işlem seçildi</span>
            {chosen.length > 0 && (
              missingLot ? (
                <span className="text-red-600 font-bold">Seçilenlerin lotunu girin</span>
              ) : (
                <span className="font-bold">
                  Net: <span className={moneyColor(totalNet)}>{formatMoney(totalNet)}</span> $
                </span>
              )
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleHide}
              disabled={isBusy || chosen.length === 0}
              className={`px-4 py-3 rounded-xl text-[12px] font-black ${chosen.length === 0 ? 'bg-gray-100 text-gray-300' : 'bg-gray-200 text-gray-600'}`}
            >
              {showHidden ? 'GERİ AL' : 'GİZLE'}
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={isBusy || chosen.length === 0 || missingLot || !selectedAccount}
              className={`flex-1 py-3 rounded-xl text-[13px] font-black ${
                isBusy || chosen.length === 0 || missingLot ? 'bg-gray-200 text-gray-400' : 'bg-blue-600 text-white'
              }`}
            >
              {isBusy ? 'İŞLENİYOR...' : 'SEÇİLENLERİ AKTAR'}
            </button>
          </div>
          {message && <p className="text-center text-[12px] font-bold text-blue-600">{message}</p>}
        </div>
      </div>
    </>
  );
};

export default Mt5ImportSheet;
