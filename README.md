# 流亡黯道2台服查價

給《流亡黯道 2》（Path of Exile 2）**台服**用的 Windows 查價工具。程式在背景與系統匣執行。遊戲中把滑鼠移到物品上：

- 按 **Ctrl+D**：讀取物品、查詢台服交易市集。預設由右下角的小價直接報價，點對話框可打開完整浮窗
- 按 **Ctrl+Shift+D**：讀取同一件物品，直接在瀏覽器打開台服交易站的同等搜尋，不開浮窗

這是非官方玩家工具，與 Grinding Gear Games、熱酷科技無關。所有查價、通貨比值與開啟交易站的網址都只使用台服 `https://pathofexile.tw`，不會連到國際服。

## 功能

- 系統匣常駐，不佔工作列
- 啟動後會跳出通知，告訴你程式已在執行，以及目前的查價熱鍵
- 預設熱鍵 `Ctrl+D`：模擬遊戲內複製（`Ctrl+C`），解析繁體中文的物品文字
- 預設熱鍵 `Ctrl+Shift+D`：同一件物品直接開台服交易站搜尋。沒對到物品時，打開目前聯盟的搜尋頁
- 查詢台服 PoE2 交易站 `https://pathofexile.tw/trade2`
- 預設查價顯示是右下角小價：查出結果後用對話框報市場最低價與快速出售建議價，可一鍵複製
- 市場最低價會用台服即時比值，從所有通貨的相同詞綴掛單裡找出換算後最便宜的一筆，並用該掛單原本的通貨顯示。建議價也看跨通貨換算後最便宜的真實賣家，不會只看賣家最多的那種通貨
- 浮窗上方可切換「一般」與「底材」。底材模式只查同底材的魔法裝，詞綴規則相同，物品等級預設不低於這件，汙染預設為否，品質不列入。複製到魔法裝時會自動進入底材模式，並記住上次選擇
- 完整浮窗是兩欄：左邊固定放詞綴、汙染、插槽與收合的「進階」；右邊上方是市場最低價與建議價，下面是依通貨分組的掛單
- 預設要求同一基底、每一條詞綴都用這件物品的實際數值，不會偷偷放寬。勾選詞綴的下限就是這件的數值，小數也保持原值；越低越好的詞綴則用上限。「附加 X 至 Y」這類詞綴，台服交易站只接受一個數值，比對的是兩次擲骰的平均，所以畫面會保留原本的「X 至 Y」，並標示「平均 ≥ N（交易站規則）」。找不到或太少時會明講，並提供「放寬條件」
- 物品等級、品質、上架時間、綜合屬性、跨通貨排序等放在「進階」，預設收合。汙染與插槽在左邊主條件區
- 字體大小可選小／中／大／特大，預設大。浮窗內可用 Ctrl+滾輪或 Ctrl+= / Ctrl+- 調整
- 綜合屬性（總生命、總抗性等）是可選模式，預設關閉
- 可改即刻購買／面對面、上架時間、每位賣家只看一筆
- 改條件後會自動重查，並遵守交易站流量限制
- 掛單**預設依通貨分組**，例如混沌石一區、神聖石一區，各區自己由低到高，並顯示該通貨的最低價、第二低與賣家數，以及最便宜的幾筆真實掛單價
- 可改成「換算後總價一起排」。換算值只作對照，資料來自台服交易站通貨交易所
- 點欄位標題可改依價格、物品等級、賣家、上架時間排序，再點一次切換升冪／降冪。會記住上次選擇
- 系統匣與浮窗都可打開**通貨比值**，查看神聖石、崇高石、混沌石等當下比值與讀取時間。台服交易所有流量限制，完整讀取可能需要一分鐘左右，讀到的項目會先顯示出來
- 通貨物品會另外查台服通貨交易所
- `Esc` 或浮窗上的 × 可關閉
- 可改聯盟、兩個熱鍵、掛單狀態

遊戲請使用**視窗化**或**無邊框視窗**。獨佔全螢幕時，浮窗通常無法疊在遊戲上。

## 一般使用者：直接執行

原始碼與發行檔在 [GitHub 倉庫](https://github.com/9ztz76hhvm-alt/poe2-tw-price-checker)。到 Releases 下載，**建議優先使用安裝版**：

| 檔案 | 用途 |
|---|---|
| `Poe2TwPriceCheck-<版本>-setup.exe` | 安裝版，建議使用 |
| `Poe2TwPriceCheck-<版本>-portable.exe` | 免安裝。每次啟動都會解壓到暫存資料夾，比較容易被防毒軟體反覆掃描 |

程式尚未做程式碼簽章。Windows SmartScreen 若出現「已保護您的電腦」，選「其他資訊」再「仍要執行」。

本程式需要以**系統管理員**身分執行。啟動時若出現「是否允許此 App 變更您的裝置」，請選「是」。台服客戶端或 Garena 啟動出來的遊戲常常也是系統管理員權限；若遊戲是系統管理員、查價工具不是，Windows 會擋住遊戲中的熱鍵，看起來就像按了 Ctrl+D 完全沒反應。

以系統管理員啟動後，程式會在需要時關閉 Chromium 沙箱，否則部分 Windows（含 GitHub 的 Windows 測試機與內建 Administrator 帳戶）會在啟動後立刻結束，畫面完全不出現。這只影響本機介面行程；設定與浮窗仍只載入本機頁面。

啟動成功後會看到通知：「流亡黯道2台服查價已在執行」。右下角系統匣也會出現圖示。雙擊圖示可打開設定。

### 第一次使用

1. 先開本程式，並在 UAC 提示選「是」。確認出現啟動通知與系統匣圖示。

   ![第一次啟動後的畫面](docs/screenshots/01-first-launch-uac.png)

   這張圖是先前在 Windows 測試機拍的。那台機器把 UAC 提示關掉了，所以圖上看不到「是否允許此 App 變更您的裝置」。一般電腦仍可能出現這個提示，請選「是」。

2. 確認系統匣圖示與啟動通知。

   ![系統匣與啟動通知](docs/screenshots/02-tray-startup-notification.png)

3. 再開台服《流亡黯道 2》。第一次不用改設定。預設聯盟是目前的挑戰聯盟「瓦爾克拉斯征服者」。若要改聯盟或熱鍵，雙擊系統匣圖示。

   ![設定聯盟與熱鍵](docs/screenshots/09-settings-league-hotkey.png)

4. 回到遊戲，滑鼠移到稀有物品上，按 **Ctrl+D**。右下角小價會先說正在查，再報一模一樣詞綴的筆數、最低價和建議掛價。點對話框可打開完整浮窗。

   ![小價查出價格](docs/screenshots/15-mascot-price.png)

   ![完整兩欄查價浮窗](docs/screenshots/03-overlay-rare-ctrl-d.png)

   ![小價閒置](docs/screenshots/16-mascot-idle.png)

   ![小價查詢中](docs/screenshots/17-mascot-thinking.png)

   ![小價查詢失敗](docs/screenshots/18-mascot-error.png)

   ![點開完整浮窗後小價仍在](docs/screenshots/22-overlay-and-mascot.png)

   ![底材模式查魔法裝](docs/screenshots/24-overlay-base-mode.png)

   ![小價顯示底材模式](docs/screenshots/25-mascot-base-mode.png)

   這些畫面是在測試環境用物品文字查出後拍的，不是遊戲裡真的按下 Ctrl+D。

5. 若要縮小範圍，在左邊取消某條詞綴，或改下限／上限。左邊條件欄會留在原位。停手約半秒後會自動重查。品質、物品等級、上架時間在左下「進階」。

   ![切換詞綴並修改上下限](docs/screenshots/04-toggle-mod-minmax.png)

   這張與上一張是同一套兩欄浮窗，左邊可以看到詞綴勾選與下限／上限。

6. 右邊掛單預設依通貨分組，並保留各通貨的最低、第二低與賣家數。賣家和上架時間預設收合，點列上的箭頭可展開。若要跨通貨比較，到進階勾「改用換算後總價一起排」。

   ![依通貨分組的掛單](docs/screenshots/11-grouped-currency-sort.png)

   右邊掛單依通貨分組，各組保留最低、第二低與賣家數。

7. 傳奇、通貨、寶石、換界石都可以用同一套步驟查。下面四張是改成「進階」收合之前的浮窗，條件區還全部展開。現在的預設畫面以第 4 張為準。

   ![傳奇查價，舊版展開條件](docs/screenshots/05-unique.png)

   ![通貨與交易所報價，舊版展開條件](docs/screenshots/06-currency-exchange.png)

   ![寶石查價，舊版展開條件](docs/screenshots/07-gem.png)

   ![換界石查價，舊版展開條件](docs/screenshots/08-waystone.png)

8. 需要對照主要通貨時，按浮窗上的「比值」，或在系統匣選「通貨比值」。

   ![台服通貨比值](docs/screenshots/12-currency-ratio-panel.png)

9. 按浮窗底部「在交易站開啟這次搜尋」，會用預設瀏覽器打開台服交易站。

   ![在瀏覽器開啟台服交易站](docs/screenshots/10-open-in-browser.png)

10. 在遊戲中把滑鼠移到物品上，按 **Ctrl+Shift+D**。程式會複製物品，並直接打開台服交易站的同等搜尋，不開浮窗。沒對到物品時，打開目前聯盟的搜尋頁。

   ![直接開台服交易站](docs/screenshots/13-trade-hotkey-browser.png)

   這張圖是測試時打開的台服交易站搜尋頁。畫面上的登入牆與瀏覽器提示來自當時的測試環境，不是本程式的畫面。

11. 按 **Esc** 或浮窗上的 × 關閉浮窗。查價浮窗出現時不會把遊戲焦點搶走；開始改條件後，浮窗會留著，方便繼續勾選。

若熱鍵沒反應：

1. 看有沒有啟動通知，以及系統匣有沒有圖示。
2. 在系統匣選「用剪貼簿文字查價」。若這樣查得到，代表程式與交易站正常，問題在遊戲熱鍵或複製。
3. 在系統匣選「開啟記錄檔」，把 `文件\流亡黯道2台服查價\查價記錄.log` 提供給協助排查的人。

### 熱鍵說明

- **Ctrl+D**：顯示浮窗查價。這是本工具原本的預設，也與星衡等常見查價工具相同。
- **Ctrl+Shift+D**：直接開台服交易站。已核對《流亡黯道 2》預設按鍵：移動是 WASD，技能第二組是 Ctrl+Q／E／R／T／F，引爆地雷是 Ctrl+D，撿取是 Ctrl+Z，並沒有 Ctrl+Shift+D。星衡預設是 Ctrl+D、Ctrl+Alt+D、Ctrl+Shift+G、Ctrl+Shift+R；Exiled Exchange 2 與 Awakened PoE Trade 預設是 Ctrl+D、Ctrl+Alt+D、Alt+W。這些都不是 Ctrl+Shift+D。若你同時開著 poe2.ai，它的預設查價熱鍵也是 Ctrl+Shift+D，請改其中一邊。
- 兩個熱鍵不能設成同一個組合，設定頁會拒絕儲存。若作業系統或其他程式已占用，設定頁會顯示註冊失敗。
- 沒對到物品、或複製到的不是物品文字時，會打開目前聯盟的台服搜尋頁，不會沿用上一次剪貼簿裡的舊物品。
- 若你有用地雷技能，請把查價熱鍵改成其他組合。

### Windows Defender 若跳出警告

程式尚未簽章。2026-12-30 在一台 Windows 測試機上，Microsoft Defender 定義檔日期 2026-12-28，即時保護保持開啟。對安裝檔、免安裝檔、主程式、`koffi.node` 與安裝目錄執行 `MpCmdRun -Scan -ScanType 3 -File`，結束代碼都是 0，並回報 found no threats。啟動安裝版、以及煙霧測試裡的模擬複製之後，`Get-MpThreatDetection` 與 `Get-MpThreat` 都是 0 筆。這只代表那一台測試機當時的 Defender 結果，不代表其他防毒軟體或 SmartScreen 一定不警告。

若你的電腦仍跳出警告，尤其是免安裝版，可以這樣排除：

1. 打開「Windows 安全性」。
2. 進入「病毒與威脅防護」。
3. 在「病毒與威脅防護設定」按「管理設定」。
4. 找到「排除項目」，按「新增或移除排除項目」。
5. 按「新增排除項目」。
   - 安裝版：選「資料夾」，選安裝目錄（預設通常在使用者資料夾下的本程式目錄）。
   - 免安裝版：選「檔案」，選你下載的 `Poe2TwPriceCheck-<版本>-portable.exe`。
6. 若 SmartScreen 仍攔截，回到下載的 exe，右鍵「內容」，若有「解除封鎖」就勾選後按確定。

排除之後請重新啟動本程式。若公司或學校電腦由管理員控管防毒，需要請管理員協助加入排除。

程式碼簽章可以讓 SmartScreen 顯示已驗證的發行者，但新簽的檔案仍可能先出現警告，要等信譽累積。這次沒有申請或設定任何簽章。可選做法：

- Azure Artifact Signing（原 Trusted Signing）Basic：每月 9.99 美元，含 5000 次簽章，超出每次 0.005 美元。個人開發者目前限美國與加拿大；組織可用地區以 Microsoft 文件為準。需要付費 Azure 訂閱，並完成身分驗證。
- SignPath Foundation：符合條件的開源專案可免費簽章。憑證發行者是 SignPath Foundation，不是你本人。需要公開原始碼、可驗證的自動建置、雙重驗證、程式碼簽章政策，且每次發行都要人工核准。是否接受由基金會決定。
- 一般 OV 憑證：大約每年 150 到 300 美元，全球可申請。EV 憑證從 2024 年起也不再能直接跳過 SmartScreen。

### 設定

雙擊系統匣圖示。設定頁預設只留聯盟和兩個熱鍵：

- **聯盟**：從台服交易站讀取，例如「瓦爾克拉斯征服者」「標準模式」
- **查價熱鍵**：點欄位後按下新組合鍵。預設 Ctrl+D
- **開啟交易站熱鍵**：預設 Ctrl+Shift+D

字體大小、查價顯示（小價或完整浮窗）也在設定頁。掛單狀態、詞綴容差、POESESSID、手動貼上物品文字，都在「進階」。目前台服查詢可不登入。

   ![設定頁字體特大](docs/screenshots/20-settings-xlarge.png)

   ![完整浮窗字體特大](docs/screenshots/19-overlay-font-xlarge.png)

   ![窄畫面時浮窗改為上下排列](docs/screenshots/21-overlay-stacked.png)

## 通貨比值從哪裡來

台服遊戲內的通貨交易所，目前沒有公開、免登入的資料來源。`https://pathofexile.tw/api/currency-exchange/poe2` 會回「未授權」，必須登入，而且沒有公開文件說明這是給第三方用的介面。國際服的公開小時成交資料不屬於台服，本程式不會去讀。

因此通貨比值、掛單換算與排序對照，都改用台服交易站通貨交易所：

- `POST https://pathofexile.tw/api/trade2/exchange/poe2/<聯盟>`

這是交易站上的即時賣單最低價，不是遊戲內通貨交易所的成交行情。面板會顯示讀取時間，並可手動重新整理。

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

- `.github/workflows/ci.yml`：Linux 測試與編譯，以及 `windows-latest` 煙霧測試
- `.github/workflows/release.yml`：在 `windows-latest` 打包。推送 `v*` 標籤時會先做煙霧測試，通過後才建立 Release 並附上 exe

煙霧測試會啟動打包後的程式，確認兩個熱鍵有註冊、可用繁中物品文字查到台服市集、切換詞綴會重查、掛單依通貨分組，並建立浮窗。開啟交易站熱鍵會產生台服搜尋網址；沒有物品文字時改開目前聯盟搜尋頁，且不留下浮窗。Windows 上還會開一個標題為「流亡黯道 2」的測試視窗，模擬複製後走同一條查價流程。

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

## 解析範圍

解析器處理台服客戶端的繁中物品文字，包括：

- 物品種類、稀有度、名稱、基底
- 傳奇、稀有、魔法、普通
- 通貨與堆疊數量
- 技能寶石等級與品質
- 物品等級、插槽、需求
- 換界石階級與地圖數值
- 固定詞綴、增幅、工藝、破裂、褻瀆、附魔等標記
- `Ctrl+Alt+C` 進階複製格式
- 全形冒號、長度不固定的分隔線
- 未鑑定、已汙染、已複製

詞綴會對到台服 `stats` 資料的交易站編號，再組成查詢。

## 測試

```bash
npm test
```

測試使用 `tests/fixtures/` 裡的繁中物品文字樣本，並涵蓋各類詞綴的解析與篩選對應、分組排序、熱鍵衝突、沒有物品時改開聯盟搜尋頁，以及台服網址。

若要對真實台服 API 做一次查詢：

```bash
npm run live-check
```

在 Windows 上，打包後可再跑：

```bash
npm run pack
npm run smoke:win
```

## 授權

MIT。詳見 `LICENSE` 與 `NOTICE.md`。
