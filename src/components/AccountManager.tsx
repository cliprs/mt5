import React, { useEffect, useState } from 'react';
import { useAccounts, COMMISSION_PER_LOT } from '../context/AccountsContext';
import { IoTrashOutline, IoChevronDown } from 'react-icons/io5';
import { PRESET_LOGOS, getAccountLogo, resizeImageToDataUrl } from '../utils/logo';
import Mt5ImportSheet from './Mt5ImportSheet';

const joinDateTime = (parts: { date: string; h: string; m: string; s: string }) => {
  if (!parts.date) return '';
  const [year, month, day] = parts.date.split('-');
  return `${year}.${month}.${day} ${parts.h.padStart(2, '0')}:${parts.m.padStart(2, '0')}:${parts.s.padStart(2, '0')}`;
};

const createTradeFormState = () => ({
  symbol: 'XAUUSD', side: 'sell' as 'buy' | 'sell', volume: '',
  openPrice: '', closePrice: '',
  openDate: '', openH: '', openM: '', openS: '',
  closeDate: '', closeH: '', closeM: '', closeS: '',
});

const createBalanceFormState = () => ({
  amount: '', date: '', h: '', m: '', s: ''
});

const createEditFormState = () => ({
  volume: '', openPrice: '', closePrice: '',
  openDate: '', openH: '', openM: '', openS: '',
  closeDate: '', closeH: '', closeM: '', closeS: '',
});

const splitDateTime = (value: string) => {
  if (!value) return { date: '', h: '00', m: '00', s: '00' };
  const [datePart, timePart = '00:00:00'] = value.split(' ');
  const [year, month, day] = datePart.split('.');
  const [h = '00', m = '00', s = '00'] = timePart.split(':');
  return { date: `${year}-${month}-${day}`, h, m, s };
};

const sanitizePositive = (value: string) => value.replace(/[^0-9.]/g, '');
const sanitizeDigits = (value: string) => value.replace(/[^0-9]/g, '');

const buildDateTime = (date: string, h: string, m: string, s: string): Date | null => {
  if (!date) return null;
  const hh = (h || '0').padStart(2, '0');
  const mm = (m || '0').padStart(2, '0');
  const ss = (s || '0').padStart(2, '0');
  const d = new Date(`${date}T${hh}:${mm}:${ss}`);
  return Number.isNaN(d.getTime()) ? null : d;
};

const isCloseBeforeOpen = (form: { openDate: string; openH: string; openM: string; openS: string; closeDate: string; closeH: string; closeM: string; closeS: string }) => {
  const open = buildDateTime(form.openDate, form.openH, form.openM, form.openS);
  const close = buildDateTime(form.closeDate, form.closeH, form.closeM, form.closeS);
  if (!open || !close) return false;
  return close < open;
};

const calcPreviewProfit = (side: 'buy' | 'sell', volume: number, openPrice: number, closePrice: number) => {
  const pointDiff = side === 'buy' ? closePrice - openPrice : openPrice - closePrice;
  const gross = pointDiff * volume * 100;
  const commission = Number((volume * COMMISSION_PER_LOT).toFixed(2)) * -1;
  return { gross: Number(gross.toFixed(2)), commission, net: Number((gross + commission).toFixed(2)) };
};

const AccountManager: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { accounts, selectedAccountId, selectedAccount, selectAccount, addEntry, removeEntry, updateTradeEntry, updateAccountDetails, addAccount } = useAccounts();
  const [entryType, setEntryType] = useState<'trade' | 'deposit' | 'withdraw'>('trade');
  const [statusMessage, setStatusMessage] = useState('');
  const [closeTimeTouched, setCloseTimeTouched] = useState(false);

  const [tradeForm, setTradeForm] = useState(createTradeFormState);
  const [balanceForm, setBalanceForm] = useState(createBalanceFormState);
  const [accountForm, setAccountForm] = useState({ name: '', accountNo: '', server: '' });
  const [ticketToDelete, setTicketToDelete] = useState('');
  const [newAccountForm, setNewAccountForm] = useState({ name: '', accountNo: '', server: '' });
  const [isAccountPickerOpen, setIsAccountPickerOpen] = useState(false);
  const [editTicketId, setEditTicketId] = useState('');
  const [editForm, setEditForm] = useState(createEditFormState);
  const [editLoadedDeal, setEditLoadedDeal] = useState<{ symbol: string; type: string } | null>(null);
  const [editCloseTimeTouched, setEditCloseTimeTouched] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);

  const tradeDateInvalid = isCloseBeforeOpen(tradeForm);
  const editDateInvalid = isCloseBeforeOpen(editForm);

  const tradePreviewReady = Boolean(tradeForm.volume && tradeForm.openPrice && tradeForm.closePrice);
  const tradePreview = tradePreviewReady
    ? calcPreviewProfit(tradeForm.side, Number(tradeForm.volume), Number(tradeForm.openPrice), Number(tradeForm.closePrice))
    : null;

  useEffect(() => {
    if (!isOpen) return;
    setStatusMessage('');
    setTradeForm(createTradeFormState());
    setBalanceForm(createBalanceFormState());
    setTicketToDelete('');
    setCloseTimeTouched(false);
    setIsAccountPickerOpen(false);
    setEditTicketId('');
    setEditForm(createEditFormState());
    setEditLoadedDeal(null);
    setEditCloseTimeTouched(false);
    if (selectedAccount) {
      setAccountForm({ name: selectedAccount.name, accountNo: selectedAccount.accountNo, server: selectedAccount.server });
    }
  }, [isOpen, selectedAccountId]);

  const handleTradeChange = (field: keyof typeof tradeForm, value: string) => {
    const isTimePart = ['openDate', 'openH', 'openM', 'openS'].includes(field);
    setTradeForm(prev => {
      const nextState = { ...prev, [field]: value };
      if (isTimePart && !closeTimeTouched) {
        const correspondingCloseField = field.replace('open', 'close') as keyof typeof tradeForm;
        (nextState as any)[correspondingCloseField] = value;
      }
      return nextState;
    });
    if (field.startsWith('close')) setCloseTimeTouched(true);
  };
  
  const handleAddAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newAccountForm.name.trim() || !newAccountForm.accountNo.trim() || !newAccountForm.server.trim()) {
      setStatusMessage('Yeni hesap için tüm alanları doldurun.');
      return;
    }
    await addAccount({
      name: newAccountForm.name.trim(),
      accountNo: newAccountForm.accountNo.trim(),
      server: newAccountForm.server.trim(),
    });
    setStatusMessage('Yeni hesap oluşturuldu.');
    setNewAccountForm({ name: '', accountNo: '', server: '' });
  };

  const handleLogoChange = async (logo: string | undefined) => {
    if (!selectedAccountId) return;
    try {
      await updateAccountDetails(selectedAccountId, { logo });
      setStatusMessage(logo ? 'Logo güncellendi.' : 'Varsayılan logoya dönüldü.');
    } catch (e) { setStatusMessage('Hata: Logo kaydedilemedi.'); }
  };

  const handleLogoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      await handleLogoChange(await resizeImageToDataUrl(file));
    } catch (e) { setStatusMessage('Hata: Görsel okunamadı.'); }
  };

  const handleEditTradeChange = (field: keyof typeof editForm, value: string) => {
    const isTimePart = ['openDate', 'openH', 'openM', 'openS'].includes(field);
    setEditForm(prev => {
      const nextState = { ...prev, [field]: value };
      if (isTimePart && !editCloseTimeTouched) {
        const correspondingCloseField = field.replace('open', 'close') as keyof typeof editForm;
        (nextState as any)[correspondingCloseField] = value;
      }
      return nextState;
    });
    if (field.startsWith('close')) setEditCloseTimeTouched(true);
  };

  const handleLoadTicket = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedAccount || !editTicketId.trim()) return;
    const deal = selectedAccount.history.find(d => d.id === editTicketId.trim());
    if (!deal) {
      setStatusMessage(`İşlem ${editTicketId} bulunamadı.`);
      setEditLoadedDeal(null);
      return;
    }
    if (deal.type === 'balance') {
      setStatusMessage('Bu ticket bir deposit/withdraw kaydı, sadece trade işlemleri düzenlenebilir.');
      setEditLoadedDeal(null);
      return;
    }
    const open = splitDateTime(deal.openTime);
    const close = splitDateTime(deal.closeTime);
    setEditForm({
      volume: String(deal.volume),
      openPrice: String(deal.openPrice),
      closePrice: String(deal.closePrice),
      openDate: open.date, openH: open.h, openM: open.m, openS: open.s,
      closeDate: close.date, closeH: close.h, closeM: close.m, closeS: close.s,
    });
    setEditLoadedDeal({ symbol: deal.symbol, type: deal.type });
    setEditCloseTimeTouched(true);
    setStatusMessage(`İşlem ${editTicketId} yüklendi, düzenleyebilirsiniz.`);
  };

  const handleUpdateTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedAccountId || !editLoadedDeal) return;
    if (isCloseBeforeOpen(editForm)) {
      setStatusMessage('Kapanış zamanı, açılış zamanından önce olamaz.');
      return;
    }
    const openTime = joinDateTime({ date: editForm.openDate, h: editForm.openH, m: editForm.openM, s: editForm.openS });
    const closeTime = joinDateTime({ date: editForm.closeDate, h: editForm.closeH, m: editForm.closeM, s: editForm.closeS });
    const updated = await updateTradeEntry(selectedAccountId, editTicketId.trim(), {
      volume: Number(editForm.volume || '0'),
      openPrice: Number(editForm.openPrice || '0'),
      closePrice: Number(editForm.closePrice || '0'),
      openTime,
      closeTime,
    });
    if (updated) {
      setStatusMessage(`İşlem ${editTicketId} güncellendi.`);
      setEditTicketId('');
      setEditForm(createEditFormState());
      setEditLoadedDeal(null);
      setEditCloseTimeTouched(false);
    } else {
      setStatusMessage(`İşlem ${editTicketId} bulunamadı.`);
    }
  };

  const handleDeleteTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedAccountId || !ticketToDelete) return;
    const removed = await removeEntry(selectedAccountId, ticketToDelete);
    if (removed) {
      setStatusMessage(`İşlem ${ticketToDelete} silindi.`);
      setTicketToDelete('');
    } else {
      setStatusMessage(`İşlem ${ticketToDelete} bulunamadı.`);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedAccountId) return;
    if (entryType === 'trade' && isCloseBeforeOpen(tradeForm)) {
      setStatusMessage('Kapanış zamanı, açılış zamanından önce olamaz.');
      return;
    }
    try {
      if (entryType === 'trade') {
        const openTime = joinDateTime({ date: tradeForm.openDate, h: tradeForm.openH, m: tradeForm.openM, s: tradeForm.openS });
        const closeTime = joinDateTime({ date: tradeForm.closeDate, h: tradeForm.closeH, m: tradeForm.closeM, s: tradeForm.closeS });
        await addEntry(selectedAccountId, {
          kind: 'trade',
          symbol: tradeForm.symbol,
          side: tradeForm.side,
          volume: Number(tradeForm.volume),
          openPrice: Number(tradeForm.openPrice),
          closePrice: Number(tradeForm.closePrice),
          openTime,
          closeTime,
        });
        setStatusMessage('İşlem eklendi.');
      } else {
        const timestamp = joinDateTime({ date: balanceForm.date, h: balanceForm.h, m: balanceForm.m, s: balanceForm.s });
        await addEntry(selectedAccountId, { kind: entryType, amount: Number(balanceForm.amount), timestamp });
        setStatusMessage(`${entryType} eklendi.`);
      }
      setTradeForm(createTradeFormState());
      setBalanceForm(createBalanceFormState());
      setCloseTimeTouched(false);
    } catch (e) { setStatusMessage('Hata: Formu kontrol edin.'); }
  };
  
  return (
    <>
      <div
        className={`fixed inset-0 bg-black/60 backdrop-blur-sm z-[120] transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />
      <div
        className={`fixed bottom-0 inset-x-0 z-[130] mx-auto w-full sm:max-w-2xl bg-white rounded-t-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] transform transition-transform duration-300 ease-out ${
          isOpen ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-gray-300" />
        </div>
        <div className="bg-gray-50 px-6 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div><h2 className="text-lg font-bold text-black">Yönetim Paneli</h2><p className="text-[11px] text-gray-500 uppercase tracking-wider font-semibold">Bulut Senkronizasyonu Aktif</p></div>
          <button onClick={onClose} className="w-8 h-8 flex items-center justify-center bg-gray-200 rounded-full text-gray-600 hover:bg-gray-300 transition-colors">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y p-4 sm:p-6 space-y-6">
          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-6">
              <div className="space-y-2">
                <h3 className="text-[12px] font-bold text-gray-400 uppercase tracking-tight">Aktif Hesaplar</h3>
                <button
                  type="button"
                  onClick={() => setIsAccountPickerOpen((prev) => !prev)}
                  className="w-full text-left p-3 rounded-2xl border-2 border-blue-500 bg-blue-50 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-black truncate">{selectedAccount?.name ?? 'Hesap seçilmedi'}</div>
                    <div className="text-[11px] text-gray-500 font-medium truncate">
                      {selectedAccount ? `${selectedAccount.accountNo} • ${selectedAccount.server}` : '---'}
                    </div>
                  </div>
                  <IoChevronDown
                    size={18}
                    className={`text-blue-600 shrink-0 transition-transform ${isAccountPickerOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {isAccountPickerOpen && (
                  <div className="space-y-2 pt-1">
                    {accounts
                      .filter((acc) => acc.id !== selectedAccountId)
                      .map((acc) => (
                        <button
                          key={acc.id}
                          onClick={() => {
                            selectAccount(acc.id);
                            setIsAccountPickerOpen(false);
                          }}
                          className="w-full text-left p-3 rounded-2xl border-2 border-gray-100 bg-gray-50"
                        >
                          <div className="text-[14px] font-bold text-black">{acc.name}</div>
                          <div className="text-[11px] text-gray-500 font-medium">{acc.accountNo} • {acc.server}</div>
                        </button>
                      ))}
                    {accounts.length <= 1 && (
                      <p className="text-[12px] text-gray-400 px-1">Başka aktif hesap yok.</p>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsImportOpen(true)}
                disabled={!selectedAccount}
                className="w-full py-3.5 rounded-2xl text-[13px] font-black bg-emerald-600 text-white shadow-md"
              >
                MT5'TEN İŞLEM AKTAR
              </button>
              <div className="bg-blue-50 rounded-2xl p-4 border border-blue-100 space-y-2">
                <h3 className="text-[12px] font-bold text-blue-800 uppercase tracking-tight">Yeni Hesap Ekle</h3>
                <form onSubmit={handleAddAccount} className="space-y-2">
                  <input className="w-full rounded-xl bg-white border border-blue-200 px-4 py-2.5 text-[13px] font-bold outline-none" value={newAccountForm.name} onChange={e => setNewAccountForm({...newAccountForm, name: e.target.value.toUpperCase()})} placeholder="İSİM SOYİSİM" />
                  <input className="w-full rounded-xl bg-white border border-blue-200 px-4 py-2.5 text-[13px] font-bold outline-none" value={newAccountForm.accountNo} onChange={e => setNewAccountForm({...newAccountForm, accountNo: sanitizeDigits(e.target.value)})} placeholder="HESAP NUMARASI" />
                  <input className="w-full rounded-xl bg-white border border-blue-200 px-4 py-2.5 text-[13px] font-bold outline-none" value={newAccountForm.server} onChange={e => setNewAccountForm({...newAccountForm, server: e.target.value})} placeholder="SUNUCU (BROKER)" />
                  <button type="submit" className="w-full py-2.5 rounded-xl text-[12px] font-black bg-blue-600 text-white shadow-md">HESAP OLUŞTUR</button>
                </form>
              </div>
              <div className="space-y-3">
                <h3 className="text-[12px] font-bold text-gray-400 uppercase tracking-tight">Hesap Bilgilerini Düzenle</h3>
                <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={accountForm.name} onChange={e => setAccountForm({...accountForm, name: e.target.value.toUpperCase()})} placeholder="İSİM SOYİSİM" />
                <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={accountForm.accountNo} onChange={e => setAccountForm({...accountForm, accountNo: sanitizeDigits(e.target.value)})} placeholder="HESAP NUMARASI" />
                <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={accountForm.server} onChange={e => setAccountForm({...accountForm, server: e.target.value})} placeholder="SUNUCU (BROKER)" />
                <button onClick={() => updateAccountDetails(selectedAccountId!, accountForm)} className="w-full py-3 rounded-xl text-[13px] font-black bg-black text-white shadow-lg">BİLGİLERİ KAYDET</button>
              </div>
              {selectedAccount && (
                <div className="space-y-3">
                  <h3 className="text-[12px] font-bold text-gray-400 uppercase tracking-tight">Hesap Logosu</h3>
                  <div className="flex items-center gap-3 p-3 rounded-2xl bg-gray-50 border border-gray-100">
                    <img src={getAccountLogo(selectedAccount)} alt="Mevcut logo" className="w-12 h-12 rounded-xl object-contain bg-white shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-black truncate">{selectedAccount.accountNo}</div>
                      <div className="text-[11px] text-gray-500 font-medium">{selectedAccount.logo ? 'Özel logo' : 'Varsayılan logo'}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {PRESET_LOGOS.map((preset) => (
                      <button
                        key={preset.src}
                        type="button"
                        onClick={() => handleLogoChange(preset.src)}
                        className={`flex flex-col items-center gap-1 p-2 rounded-xl border-2 ${selectedAccount.logo === preset.src ? 'border-blue-500 bg-blue-50' : 'border-gray-100 bg-white'}`}
                      >
                        <img src={preset.src} alt={preset.label} className="w-10 h-10 object-contain" />
                        <span className="text-[10px] font-bold text-gray-600">{preset.label}</span>
                      </button>
                    ))}
                    <label className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl border-2 border-dashed border-gray-300 bg-white cursor-pointer">
                      <span className="text-[20px] leading-none text-gray-400">+</span>
                      <span className="text-[10px] font-bold text-gray-600">Görsel Yükle</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
                    </label>
                  </div>
                  {selectedAccount.logo && (
                    <button type="button" onClick={() => handleLogoChange(undefined)} className="w-full py-2.5 rounded-xl text-[12px] font-black bg-gray-200 text-gray-600">VARSAYILAN LOGOYA DÖN</button>
                  )}
                </div>
              )}
              <div className="bg-amber-50 rounded-2xl p-4 border border-amber-100 space-y-3">
                <h3 className="text-[12px] font-bold text-amber-800 uppercase tracking-tight">İşlem Düzelt</h3>
                <form onSubmit={handleLoadTicket} className="flex gap-2">
                  <input
                    className="flex-1 min-w-0 rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[13px] font-bold outline-none"
                    value={editTicketId}
                    onChange={e => { setEditTicketId(sanitizeDigits(e.target.value)); setEditLoadedDeal(null); }}
                    placeholder="TICKET NUMARASI"
                    inputMode="numeric"
                  />
                  <button type="submit" disabled={!editTicketId} className={`px-4 rounded-xl text-[12px] font-black transition-all shrink-0 ${editTicketId ? 'bg-amber-600 text-white shadow-md' : 'bg-gray-200 text-gray-400'}`}>GETİR</button>
                </form>
                {editLoadedDeal && (
                  <form onSubmit={handleUpdateTicket} className="space-y-2">
                    <p className="text-[11px] text-amber-700 font-semibold">{editLoadedDeal.symbol}, {editLoadedDeal.type.toUpperCase()}</p>
                    <input className="w-full rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[13px] font-bold outline-none" value={editForm.volume} onChange={e => handleEditTradeChange('volume', sanitizePositive(e.target.value))} placeholder="LOT" />
                    <div className="grid grid-cols-2 gap-2">
                      <input className="w-full rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[13px] font-bold outline-none" value={editForm.openPrice} onChange={e => handleEditTradeChange('openPrice', sanitizePositive(e.target.value))} placeholder="Açılış Fiyatı" />
                      <input className="w-full rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[13px] font-bold outline-none" value={editForm.closePrice} onChange={e => handleEditTradeChange('closePrice', sanitizePositive(e.target.value))} placeholder="Kapanış Fiyatı" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-amber-700 ml-2 uppercase">Açılış Zamanı</span>
                      <div className="grid grid-cols-4 gap-2 mt-1">
                        <input type="date" className="col-span-4 w-full rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[12px] font-bold" value={editForm.openDate} onChange={e => handleEditTradeChange('openDate', e.target.value)} />
                        <input type="number" className="w-full rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[12px] font-bold text-center" value={editForm.openH} onChange={e => handleEditTradeChange('openH', e.target.value)} placeholder="SS" max="23" min="0" />
                        <input type="number" className="w-full rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[12px] font-bold text-center" value={editForm.openM} onChange={e => handleEditTradeChange('openM', e.target.value)} placeholder="DD" max="59" min="0" />
                        <input type="number" className="w-full rounded-xl bg-white border border-amber-200 px-4 py-2.5 text-[12px] font-bold text-center" value={editForm.openS} onChange={e => handleEditTradeChange('openS', e.target.value)} placeholder="sn" max="59" min="0" />
                      </div>
                    </div>
                    <div>
                      <span className={`text-[10px] font-bold ml-2 uppercase ${editDateInvalid ? 'text-red-600' : 'text-amber-700'}`}>Kapanış Zamanı</span>
                      <div className="grid grid-cols-4 gap-2 mt-1">
                        <input type="date" className={`col-span-4 w-full rounded-xl border px-4 py-2.5 text-[12px] font-bold ${editDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-white border-amber-200'}`} value={editForm.closeDate} onChange={e => handleEditTradeChange('closeDate', e.target.value)} />
                        <input type="number" className={`w-full rounded-xl border px-4 py-2.5 text-[12px] font-bold text-center ${editDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-white border-amber-200'}`} value={editForm.closeH} onChange={e => handleEditTradeChange('closeH', e.target.value)} placeholder="SS" max="23" min="0" />
                        <input type="number" className={`w-full rounded-xl border px-4 py-2.5 text-[12px] font-bold text-center ${editDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-white border-amber-200'}`} value={editForm.closeM} onChange={e => handleEditTradeChange('closeM', e.target.value)} placeholder="DD" max="59" min="0" />
                        <input type="number" className={`w-full rounded-xl border px-4 py-2.5 text-[12px] font-bold text-center ${editDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-white border-amber-200'}`} value={editForm.closeS} onChange={e => handleEditTradeChange('closeS', e.target.value)} placeholder="sn" max="59" min="0" />
                      </div>
                      {editDateInvalid && (
                        <p className="text-[10px] text-red-600 font-semibold mt-1 ml-2">Kapanış zamanı açılıştan önce olamaz.</p>
                      )}
                    </div>
                    <button type="submit" disabled={editDateInvalid} className={`w-full py-2.5 rounded-xl text-[12px] font-black shadow-md ${editDateInvalid ? 'bg-gray-200 text-gray-400' : 'bg-amber-600 text-white'}`}>İŞLEMİ GÜNCELLE</button>
                  </form>
                )}
              </div>
              <div className="bg-red-50 rounded-2xl p-4 border border-red-100">
                <h3 className="text-[12px] font-bold text-red-800 mb-3 flex items-center gap-2"><IoTrashOutline size={16} /> İŞLEM SİL</h3>
                <form onSubmit={handleDeleteTicket} className="space-y-2">
                  <input className="w-full rounded-xl bg-white border border-red-200 px-4 py-2.5 text-[13px] font-bold outline-none" value={ticketToDelete} onChange={e => setTicketToDelete(sanitizeDigits(e.target.value))} placeholder="TICKET NUMARASI" />
                  <button type="submit" disabled={!ticketToDelete} className={`w-full py-2.5 rounded-xl text-[11px] font-black transition-all ${ticketToDelete ? 'bg-red-600 text-white shadow-md' : 'bg-gray-200 text-gray-400'}`}>İŞLEMİ KALICI OLARAK SİL</button>
                </form>
              </div>
            </div>
            <div className="space-y-4">
              <h3 className="text-[12px] font-bold text-gray-400 uppercase tracking-tight">Yeni İşlem Ekle</h3>
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="flex bg-gray-100 p-1 rounded-xl">
                  {(['trade', 'deposit', 'withdraw'] as const).map(type => (
                    <button key={type} type="button" onClick={() => setEntryType(type)} className={`flex-1 py-2 rounded-lg text-[11px] font-bold transition-all ${entryType === type ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500'}`}>{type.toUpperCase()}</button>
                  ))}
                </div>
                {entryType === 'trade' ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={tradeForm.symbol} onChange={e => handleTradeChange('symbol', e.target.value.toUpperCase())} placeholder="XAUUSD" />
                      <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={tradeForm.volume} onChange={e => handleTradeChange('volume', sanitizePositive(e.target.value))} placeholder="LOT" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setTradeForm(prev => ({...prev, side: 'buy'}))} className={`flex-1 py-2 rounded-xl text-[12px] font-black border-2 ${tradeForm.side === 'buy' ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-100 text-gray-400'}`}>BUY</button>
                      <button type="button" onClick={() => setTradeForm(prev => ({...prev, side: 'sell'}))} className={`flex-1 py-2 rounded-xl text-[12px] font-black border-2 ${tradeForm.side === 'sell' ? 'bg-red-600 border-red-600 text-white' : 'border-gray-100 text-gray-400'}`}>SELL</button>
                    </div>
                    <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={tradeForm.openPrice} onChange={e => handleTradeChange('openPrice', sanitizePositive(e.target.value))} placeholder="Açılış Fiyatı" />
                    <div>
                      <span className="text-[10px] font-bold text-gray-400 ml-2 uppercase">Açılış Zamanı</span>
                      <div className="grid grid-cols-4 gap-2 mt-1">
                        <input type="date" className="col-span-4 w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold" value={tradeForm.openDate} onChange={e => handleTradeChange('openDate', e.target.value)} />
                        <input type="number" className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold text-center" value={tradeForm.openH} onChange={e => handleTradeChange('openH', e.target.value)} placeholder="SS" max="23" min="0" />
                        <input type="number" className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold text-center" value={tradeForm.openM} onChange={e => handleTradeChange('openM', e.target.value)} placeholder="DD" max="59" min="0" />
                        <input type="number" className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold text-center" value={tradeForm.openS} onChange={e => handleTradeChange('openS', e.target.value)} placeholder="sn" max="59" min="0" />
                      </div>
                    </div>
                    <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={tradeForm.closePrice} onChange={e => handleTradeChange('closePrice', sanitizePositive(e.target.value))} placeholder="Kapanış Fiyatı" />
                     <div>
                      <span className={`text-[10px] font-bold ml-2 uppercase ${tradeDateInvalid ? 'text-red-600' : 'text-gray-400'}`}>Kapanış Zamanı</span>
                      <div className="grid grid-cols-4 gap-2 mt-1">
                        <input type="date" className={`col-span-4 w-full rounded-xl border px-4 py-3 text-[12px] font-bold ${tradeDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-gray-100 border-none'}`} value={tradeForm.closeDate} onChange={e => handleTradeChange('closeDate', e.target.value)} />
                        <input type="number" className={`w-full rounded-xl border px-4 py-3 text-[12px] font-bold text-center ${tradeDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-gray-100 border-none'}`} value={tradeForm.closeH} onChange={e => handleTradeChange('closeH', e.target.value)} placeholder="SS" max="23" min="0" />
                        <input type="number" className={`w-full rounded-xl border px-4 py-3 text-[12px] font-bold text-center ${tradeDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-gray-100 border-none'}`} value={tradeForm.closeM} onChange={e => handleTradeChange('closeM', e.target.value)} placeholder="DD" max="59" min="0" />
                        <input type="number" className={`w-full rounded-xl border px-4 py-3 text-[12px] font-bold text-center ${tradeDateInvalid ? 'bg-red-50 border-red-400 text-red-700' : 'bg-gray-100 border-none'}`} value={tradeForm.closeS} onChange={e => handleTradeChange('closeS', e.target.value)} placeholder="sn" max="59" min="0" />
                      </div>
                      {tradeDateInvalid && (
                        <p className="text-[10px] text-red-600 font-semibold mt-1 ml-2">Kapanış zamanı açılıştan önce olamaz.</p>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <input className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[13px] font-bold" value={balanceForm.amount} onChange={e => setBalanceForm({...balanceForm, amount: sanitizePositive(e.target.value)})} placeholder="TUTAR ($)" />
                    <span className="text-[10px] font-bold text-gray-400 ml-2 uppercase">İşlem Zamanı</span>
                    <div className="grid grid-cols-4 gap-2 mt-1">
                      <input type="date" className="col-span-4 w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold" value={balanceForm.date} onChange={e => setBalanceForm({...balanceForm, date: e.target.value})} />
                      <input type="number" className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold text-center" value={balanceForm.h} onChange={e => setBalanceForm({...balanceForm, h: e.target.value})} placeholder="SS" max="23" min="0" />
                      <input type="number" className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold text-center" value={balanceForm.m} onChange={e => setBalanceForm({...balanceForm, m: e.target.value})} placeholder="DD" max="59" min="0" />
                      <input type="number" className="w-full rounded-xl bg-gray-100 border-none px-4 py-3 text-[12px] font-bold text-center" value={balanceForm.s} onChange={e => setBalanceForm({...balanceForm, s: e.target.value})} placeholder="sn" max="59" min="0" />
                    </div>
                  </>
                )}
                {entryType === 'trade' && tradePreview && (
                  <div className="rounded-2xl p-4 bg-gray-50 border border-gray-100 space-y-1.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-gray-500 font-semibold">Brüt Kâr/Zarar</span>
                      <span className={`font-bold ${tradePreview.gross >= 0 ? 'text-mt5-blue' : 'text-mt5-red'}`}>{tradePreview.gross.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-gray-500 font-semibold">Komisyon</span>
                      <span className="font-bold text-black">{tradePreview.commission.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center justify-between text-[13px] pt-1.5 border-t border-gray-200">
                      <span className="text-black font-bold">Net Sonuç</span>
                      <span className={`font-black ${tradePreview.net >= 0 ? 'text-mt5-blue' : 'text-mt5-red'}`}>{tradePreview.net.toFixed(2)}</span>
                    </div>
                  </div>
                )}
                <button type="submit" disabled={entryType === 'trade' && tradeDateInvalid} className={`w-full py-4 rounded-2xl text-[14px] font-black uppercase ${entryType === 'trade' && tradeDateInvalid ? 'bg-gray-200 text-gray-400' : 'bg-blue-600 text-white'}`}>EKLE VE KAYDET</button>
              </form>
            </div>
          </div>
        </div>
        {statusMessage && <div className="bg-blue-600 text-white px-6 py-2 text-center text-[12px] font-bold animate-pulse shrink-0">{statusMessage}</div>}
      </div>
      <Mt5ImportSheet isOpen={isOpen && isImportOpen} onClose={() => setIsImportOpen(false)} />
    </>
  );
};

export default AccountManager;
