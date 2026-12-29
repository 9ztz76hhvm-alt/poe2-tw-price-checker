# 流亡黯道2台服查價

給《流亡黯道 2》（Path of Exile 2）**台服**用的 Windows 查價工具。程式在背景與系統匣執行。遊戲中把滑鼠移到物品上，按下 **Ctrl+D**，就會讀取物品文字、查詢台服交易市集，並在游標旁顯示目前掛單價格。

這是非官方玩家工具，與 Grinding Gear Games、熱酷科技無關。

## 功能

- 系統匣常駐，不佔工作列
- 預設熱鍵 `Ctrl+D`：模擬遊戲內複製（`Ctrl+C`），解析繁體中文的物品文字
- 查詢台服 PoE2 交易站 `https://pathofexile.tw/trade2`
- 浮窗顯示最低價、樣本價位、掛單數量與通貨
- 通貨會另外查台服通貨交易所
- `Esc` 或點到浮窗外面即可關閉
- 可改聯盟、熱鍵、掛單狀態

遊戲請使用**視窗化**或**無邊框視窗**。獨佔全螢幕時，浮窗通常無法疊在遊戲上。

## 一般使用者：直接執行

原始碼與發行檔在 [GitHub 倉庫](https://github.com/9ztz76hhvm-alt/poe2-tw-price-checker)。到 Releases 下載其中一個檔案：

| 檔案 | 用途 |
|---|---|
| `Poe2TwPriceCheck-<版本>-setup.exe` | 安裝版 |
| `Poe2TwPriceCheck-<版本>-portable.exe` | 免安裝，雙擊即可 |

程式尚未做程式碼簽章。Windows SmartScreen 若出現「已保護您的電腦」，選「其他資訊」再「仍要執行」。

啟動後右下角系統匣會出現圖示。雙擊圖示可打開設定。

### 使用步驟

1. 先開本程式，再開台服《流亡黯道 2》。
2. 在設定確認聯盟（預設為目前的挑戰聯盟「瓦爾克拉斯征服者」）。
3. 回到遊戲，滑鼠移到物品上，按 **Ctrl+D**。
4. 游標旁會出現價格浮窗。按 **Esc**，或點浮窗以外的地方，即可關閉。

若遊戲以系統管理員身分執行，本程式也要用系統管理員身分開啟，否則 Windows 會擋住模擬按鍵與浮窗。

### 設定

雙擊系統匣圖示：

- **聯盟**：從台服交易站讀取，例如「瓦爾克拉斯征服者」「標準模式」
- **查價熱鍵**：點欄位後按下新組合鍵
- **掛單狀態**：預設「即刻購買」
- **稀有／魔法裝備帶入詞綴**：預設開啟，並以物品數值的 80% 當搜尋下限
- **POESESSID**：目前台服查詢可不登入。若之後交易站改為必須登入，再從瀏覽器複製這個 Cookie。只存在本機

也可以把物品文字貼到設定頁下方手動查價。

## 從原始碼建置

需要 Node.js 20 或更新版本。

```bash
npm ci
npm test
npm run build
npm start
```

`npm start` 可在開發時打開設定視窗。Windows 以外的系統不能模擬遊戲內複製，但仍可貼上物品文字測試解析與查價。

### 打包 Windows 執行檔

在 Windows 上：

```bash
npm ci
npm run dist:win
```

完成後，`release/` 會有安裝版與免安裝版。

倉庫也附了 GitHub Actions：

- `.github/workflows/ci.yml`：測試與編譯
- `.github/workflows/release.yml`：在 `windows-latest` 打包。推送 `v*` 標籤時會建立 Release 並附上 exe

推送 `v*` 標籤後，Windows runner 會建置安裝版與免安裝版，並附到該版本的 GitHub Release。

## 台服交易站

程式啟動時會下載並快取這些公開資料：

- `https://pathofexile.tw/api/trade2/data/leagues?realm=poe2`
- `https://pathofexile.tw/api/trade2/data/items`
- `https://pathofexile.tw/api/trade2/data/stats`
- `https://pathofexile.tw/api/trade2/data/static`
- `https://pathofexile.tw/api/trade2/data/filters`

查價時使用：

- 搜尋：`POST /api/trade2/search/poe2/<聯盟>`
- 取回掛單：`GET /api/trade2/fetch/<id>?query=<查詢編號>&realm=poe2`
- 通貨交換：`POST /api/trade2/exchange/poe2/<聯盟>`

聯盟名稱是繁中，例如 `瓦爾克拉斯征服者`。請求會遵守回應裡的 `X-Rate-Limit-*` 標頭；遇到 429 會等待後重試。

2026-12-29 從開發環境實測：上述資料、搜尋、取回掛單與通貨交換都可以在未登入狀態使用。台服政策之後若改成必須登入，請在設定填入 POESESSID。

## 解析範圍

解析器處理台服客戶端的繁中物品文字，包括：

- 物品種類、稀有度、名稱、基底
- 傳奇、稀有、魔法、普通
- 通貨與堆疊數量
- 技能寶石等級與品質
- 物品等級、插槽、需求
- 換界石階級
- 固定詞綴、增幅、工藝、破裂、褻瀆等標記
- `Ctrl+Alt+C` 進階複製格式
- 全形冒號、長度不固定的分隔線
- 未鑑定、已汙染、已複製

詞綴會對到台服 `stats` 資料的交易站編號，再組成查詢。

## 測試

```bash
npm test
```

測試使用 `tests/fixtures/` 裡的繁中物品文字樣本。

若要對真實台服 API 做一次查詢：

```bash
npm run live-check
```

## 授權

MIT。詳見 `LICENSE` 與 `NOTICE.md`。
