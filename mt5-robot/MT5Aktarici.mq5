//+------------------------------------------------------------------+
//| MT5Aktarici.mq5                                                  |
//| Kapanan işlemleri Supabase'deki mt5_inbox tablosuna gönderir.    |
//| İşlem AÇMAZ, KAPATMAZ, DEĞİŞTİRMEZ; sadece geçmişi okur.         |
//+------------------------------------------------------------------+
#property copyright "MT5 Web"
#property version   "1.00"
#property description "Kapanan işlemleri web uygulamasının gelen kutusuna gönderir. İşlem yapmaz."

input string InpSecret   = "";   // Robot şifresi
input string InpEndpoint = "https://gnpxwxnhrxgxiqutzlha.supabase.co/rest/v1/rpc/mt5_push_deals"; // Gönderim adresi
input string InpApiKey   = "sb_publishable_yw5lhwDMqVSFzr5VJo9OhA_j8nBYVt9"; // Supabase anahtarı
input int    InpDaysBack = 30;   // Kaç günlük geçmiş gönderilsin
input int    InpTimerSec = 5;    // Kontrol aralığı (saniye)

struct PosInfo
  {
   ulong             id;
   string            symbol;
   int               dir;          // 0 = buy, 1 = sell
   bool              hasIn;
   datetime          openTime;
   double            inVolume;
   double            inPriceVol;
   datetime          closeTime;
   double            outVolume;
   double            outPriceVol;
   double            commission;
   double            swap;
   double            profit;
  };

ulong  g_sent[];          // Bu oturumda başarıyla gönderilen pozisyonlar
int    g_sentTotal = 0;
string g_lastStatus = "";
string g_lastError  = "";

//+------------------------------------------------------------------+
bool IsSent(const ulong id)
  {
   for(int i = 0; i < ArraySize(g_sent); i++)
      if(g_sent[i] == id)
         return true;
   return false;
  }

//+------------------------------------------------------------------+
int GetPos(PosInfo &arr[], const ulong id)
  {
   for(int i = 0; i < ArraySize(arr); i++)
      if(arr[i].id == id)
         return i;
   int k = ArraySize(arr);
   ArrayResize(arr, k + 1);
   arr[k].id = id;
   arr[k].symbol = "";
   arr[k].dir = 0;
   arr[k].hasIn = false;
   arr[k].openTime = 0;
   arr[k].inVolume = 0;
   arr[k].inPriceVol = 0;
   arr[k].closeTime = 0;
   arr[k].outVolume = 0;
   arr[k].outPriceVol = 0;
   arr[k].commission = 0;
   arr[k].swap = 0;
   arr[k].profit = 0;
   return k;
  }

//+------------------------------------------------------------------+
string JsonEscape(const string s)
  {
   string r = s;
   StringReplace(r, "\\", "\\\\");
   StringReplace(r, "\"", "\\\"");
   return r;
  }

//+------------------------------------------------------------------+
string PriceStr(const string symbol, const double price)
  {
   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   if(digits <= 0)
      digits = 5;
   return DoubleToString(price, digits);
  }

//+------------------------------------------------------------------+
string PosToJson(const PosInfo &p)
  {
   double openPrice  = p.inPriceVol / p.inVolume;
   double closePrice = p.outPriceVol / p.outVolume;
   return StringFormat("{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"type\":\"%s\",\"volume\":%s,"
                       "\"open_time\":\"%s\",\"close_time\":\"%s\",\"open_price\":%s,\"close_price\":%s,"
                       "\"commission\":%s,\"swap\":%s,\"profit\":%s}",
                       p.id, JsonEscape(p.symbol), (p.dir == 0 ? "buy" : "sell"), DoubleToString(p.inVolume, 2),
                       TimeToString(p.openTime, TIME_DATE | TIME_SECONDS),
                       TimeToString(p.closeTime, TIME_DATE | TIME_SECONDS),
                       PriceStr(p.symbol, openPrice), PriceStr(p.symbol, closePrice),
                       DoubleToString(p.commission, 2), DoubleToString(p.swap, 2), DoubleToString(p.profit, 2));
  }

//+------------------------------------------------------------------+
void ReportError(const string msg)
  {
   if(msg != g_lastError)
      Print("MT5 Aktarıcı: ", msg);
   g_lastError = msg;
   g_lastStatus = "HATA: " + msg;
  }

//+------------------------------------------------------------------+
bool Send(const string dealsJson)
  {
   string body = "{\"p_secret\":\"" + JsonEscape(InpSecret) + "\",\"p_deals\":[" + dealsJson + "]}";
   char data[];
   int n = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, n - 1); // sondaki \0 karakterini at

   string headers = "Content-Type: application/json\r\n"
                    "apikey: " + InpApiKey + "\r\n"
                    "Authorization: Bearer " + InpApiKey + "\r\n";
   char result[];
   string resultHeaders;
   ResetLastError();
   int code = WebRequest("POST", InpEndpoint, headers, 10000, data, result, resultHeaders);
   if(code == -1)
     {
      int err = GetLastError();
      if(err == 4014)
         ReportError("WebRequest izni yok. Araçlar > Seçenekler > Uzman Danışmanlar kısmına https://gnpxwxnhrxgxiqutzlha.supabase.co adresini ekleyin.");
      else
         ReportError("Bağlantı hatası, kod " + IntegerToString(err));
      return false;
     }
   if(code != 200)
     {
      ReportError("Sunucu hatası " + IntegerToString(code) + ": " + CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8));
      return false;
     }
   g_lastError = "";
   return true;
  }

//+------------------------------------------------------------------+
void Sync()
  {
   datetime now = TimeCurrent();
   datetime sendFrom = now - (datetime)InpDaysBack * 86400;
   // Açılışı gönderim aralığından önce olan pozisyonları da yakalamak için daha geniş seç
   if(!HistorySelect(sendFrom - 60 * 86400, now + 86400))
      return;

   PosInfo pos[];
   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong t = HistoryDealGetTicket(i);
      if(t == 0)
         continue;
      long type = HistoryDealGetInteger(t, DEAL_TYPE);
      if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL)
         continue;
      ulong pid = (ulong)HistoryDealGetInteger(t, DEAL_POSITION_ID);
      if(pid == 0 || IsSent(pid))
         continue;

      long entry = HistoryDealGetInteger(t, DEAL_ENTRY);
      if(entry == DEAL_ENTRY_INOUT)
         continue;

      int k = GetPos(pos, pid);
      double vol = HistoryDealGetDouble(t, DEAL_VOLUME);
      double price = HistoryDealGetDouble(t, DEAL_PRICE);
      datetime tm = (datetime)HistoryDealGetInteger(t, DEAL_TIME);
      pos[k].commission += HistoryDealGetDouble(t, DEAL_COMMISSION) + HistoryDealGetDouble(t, DEAL_FEE);
      pos[k].swap += HistoryDealGetDouble(t, DEAL_SWAP);
      pos[k].profit += HistoryDealGetDouble(t, DEAL_PROFIT);

      if(entry == DEAL_ENTRY_IN)
        {
         if(!pos[k].hasIn || tm < pos[k].openTime)
            pos[k].openTime = tm;
         pos[k].hasIn = true;
         pos[k].symbol = HistoryDealGetString(t, DEAL_SYMBOL);
         pos[k].dir = (type == DEAL_TYPE_BUY ? 0 : 1);
         pos[k].inVolume += vol;
         pos[k].inPriceVol += price * vol;
        }
      else // DEAL_ENTRY_OUT veya DEAL_ENTRY_OUT_BY
        {
         pos[k].outVolume += vol;
         pos[k].outPriceVol += price * vol;
         if(tm > pos[k].closeTime)
            pos[k].closeTime = tm;
        }
     }

   // Sadece tamamen kapanmış pozisyonları gönder
   string batch = "";
   ulong batchIds[];
   for(int i = 0; i < ArraySize(pos); i++)
     {
      PosInfo p = pos[i];
      if(!p.hasIn || p.inVolume <= 0 || p.outVolume <= 0)
         continue;
      if(p.outVolume < p.inVolume - 0.000001)
         continue;
      if(p.closeTime < sendFrom)
         continue;

      if(batch != "")
         batch += ",";
      batch += PosToJson(p);
      int b = ArraySize(batchIds);
      ArrayResize(batchIds, b + 1);
      batchIds[b] = p.id;

      if(ArraySize(batchIds) >= 100)
        {
         if(!Flush(batch, batchIds))
            return;
        }
     }
   if(ArraySize(batchIds) > 0)
      Flush(batch, batchIds);
  }

//+------------------------------------------------------------------+
bool Flush(string &batch, ulong &batchIds[])
  {
   if(!Send(batch))
      return false;
   int n = ArraySize(batchIds);
   int s = ArraySize(g_sent);
   ArrayResize(g_sent, s + n);
   for(int i = 0; i < n; i++)
      g_sent[s + i] = batchIds[i];
   g_sentTotal += n;
   g_lastStatus = "Son gönderim: " + TimeToString(TimeLocal(), TIME_DATE | TIME_SECONDS) + " (" + IntegerToString(n) + " işlem)";
   batch = "";
   ArrayResize(batchIds, 0);
   return true;
  }

//+------------------------------------------------------------------+
void ShowStatus()
  {
   Comment("MT5 Aktarıcı çalışıyor (işlem yapmaz)\n",
           "Bu oturumda gönderilen: ", g_sentTotal, "\n",
           g_lastStatus);
  }

//+------------------------------------------------------------------+
int OnInit()
  {
   if(InpSecret == "")
     {
      Alert("MT5 Aktarıcı: Robot şifresi girilmedi.");
      return INIT_PARAMETERS_INCORRECT;
     }
   EventSetTimer(MathMax(InpTimerSec, 1));
   Sync();
   ShowStatus();
   return INIT_SUCCEEDED;
  }

//+------------------------------------------------------------------+
void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

//+------------------------------------------------------------------+
void OnTimer()
  {
   Sync();
   ShowStatus();
  }

//+------------------------------------------------------------------+
void OnTick()
  {
  }
//+------------------------------------------------------------------+
