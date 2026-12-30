# 說明與致謝

本程式是獨立實作的《流亡黯道 2》台服查價工具，不是官方產品，也與 Grinding Gear Games、熱酷科技無關。

操作方式參考了社群常見的查價流程：在遊戲中複製物品文字、解析後查詢官方交易站。這個流程見於 Awakened PoE Trade 與 Exiled Exchange 2（皆為 MIT 授權）。本倉庫沒有複製那些專案的原始碼。

交易資料、掛單與通貨比值來自台服官方交易站 `https://pathofexile.tw/trade2` 及其 `/api/trade2` 介面。本程式不讀國際服交易站，也不讀國際服的遊戲內通貨交易所公開資料。台服遊戲內通貨交易所目前沒有公開免登入來源。

Windows 版使用 Koffi（MIT）呼叫系統的前景視窗與按鍵函式，避免每次查價都啟動 PowerShell。

以系統管理員執行時，程式會關閉 Chromium 沙箱，避免 Windows 無法建立 GPU 與畫面行程而在啟動後立刻結束。
