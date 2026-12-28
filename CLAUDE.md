# yutori（家計簿アプリ）引き継ぎ書（CLAUDE.md）

このファイルは、家計簿Webアプリ開発を Claude Code が引き継ぐための文脈・規約・残作業をまとめたもの。
**このファイルをリポジトリのルートに `CLAUDE.md` として置くと、以後の Claude Code セッションが自動で読み込む。**

> ## 🟢 運用ルール（最重要・必ず守る）
> **このファイルは常に最新に保つこと。** プロジェクトに変更を加えたら（機能の追加/変更、規約の更新、ディレクトリ構成の変化、ハマりどころの発見、残作業の消化など）、**同じ作業（同じPR）の中で CLAUDE.md も必ず更新する**。「あとで」にしない。オーナーから個別指示が無くても、変更内容に合わせて自分の判断で更新する。

---

## 0. これは何か（すぐ作業を始めるための要約）

- 個人専用の家計簿Webアプリ。**アプリ名は「yutori（ゆとり）」**（PWA表示名・タイトル・トップバー/ログインのブランド表記）。現行のExcel家計簿を置き換えるのが目的。
- **アイコン/ブランド**: クリーム地＋セージグリーン＋ブラウンの“やわらかクレイ調”（ノート＋円グラフ＋お家＋yutoriラベル）。`public/` の `pwa-192/512`・`pwa-maskable-512`・`apple-touch-icon`・`favicon.svg`（PNG埋め込み）。テーマ色 `#7E9466`／背景（スプラッシュ）`#F7ECDA`（`index.html`・`vite.config.ts`）。差し替えは元PNGの黒フチ除去→各サイズ書き出し（手順は `scratchpad` の `process_icon.py` 方式）。
- 利用者は主にオーナー（ゆうき）。Mac/iPhoneのブラウザから使い、データは Supabase で同期。**えみも自分のログインを持てる**（世帯共有・§5末「世帯共有」。えみは扶養トップのシンプル表示で閲覧＋入力可）。
- すでに **本番稼働中**。基本機能＋給与/賞与PDF取込＋PWAまで実装済み。残りは §7「未完了」。
- 将来的には Apple（SwiftUI）ネイティブ＋Apple Watch へ移行する構想があるため、**データモデルは移植しやすい形を保つ**こと（§4）。

### リンク／場所
- GitHub リポジトリ: `lorecajp/budget-tracker`（GitHub Pages で公開）
- 公開URL: `https://lorecajp.github.io/budget-tracker/`（PWA: ホーム画面に追加可）
- Supabase Project URL: `https://hmmgvqoemblxqqivspvl.supabase.co`
- DBスキーマ定義: リポジトリ内 `schema_supabase.sql`
- 給与スキャンOCR: Azure Document Intelligence（Supabase Edge Function `payslip-ocr` 経由。§6）

---

## 1. 技術スタック

- フロント: **Svelte 5（runes: `$state` / `$derived` / `$effect` / `$props`）** + **Vite** + **TypeScript**
- バックエンド: **Supabase**（PostgreSQL + Auth + RLS + Edge Functions）。クライアントは `@supabase/supabase-js` v2。
- ホスティング: **GitHub Pages**（`.github/workflows/deploy.yml` の GitHub Actions でビルド＆デプロイ）
- PWA: **`vite-plugin-pwa`**（Workbox。manifest + Service Worker を自動生成。`registerType: 'autoUpdate'`）
- PDF処理: **`pdfjs-dist`（legacy ビルド）**。給与明細PDFのテキスト抽出・スキャンの画像化に使用（§6・§8の注意点に注意）。
- スキャンOCR: **Azure Document Intelligence（prebuilt-layout）** を Supabase Edge Function `payslip-ocr` 経由で呼ぶ。
- ビルド: `npm run build`（= `vite build`）。型チェック: `npm run check`。単体テスト: `npm test`（= `vitest run`。deploy.yml でもビルド前に実行＝テストが落ちるとデプロイされない）。`npm run dev` でローカル開発。

---

## 2. ディレクトリ構成

```
/（リポジトリのルート＝Viteプロジェクトのルート）
├─ index.html              # PWA/iOS用メタ（apple-touch-icon, theme-color 等）あり
├─ vite.config.ts          # base: '/budget-tracker/' + VitePWA 設定
├─ package.json
├─ schema_supabase.sql     # DB定義（テーブル/RLS/索引）。Supabaseに適用済み
├─ .env.example            # ローカル用の雛形。.env は .gitignore で除外
├─ .github/workflows/deploy.yml   # main への push で GitHub Pages へデプロイ
├─ .github/workflows/keepalive.yml# Supabase無料枠の自動停止を防ぐ定期ping（毎日。§8・§10）
├─ public/                 # favicon.svg, icons.svg, PWAアイコン(pwa-*.png, apple-touch-icon.png, maskable)
├─ supabase/
│  ├─ functions/payslip-ocr/   # Azure OCR を呼ぶ Edge Function（Deno）。index.ts + README.md
│  ├─ household_share.sql      # 世帯共有（えみ専用ログイン）の適用・連携・ロールバック
│  ├─ shifts.sql               # シフト・見込み（扶養）
│  ├─ plan.sql                 # 作り替え§12：割り当ての入れ物（列の追加＋plan_lines / fund_uses）
│  ├─ home.sql                 # 新しいホームの入れ物（何で払うか・アイコン・plan_pots）
│  ├─ cards_jcb.sql            # カードの明細にどのカードかの印（card）を足す
│  ├─ subs.sql                 # サブスクの周期（○か月ごと・○日ごと）
│  ├─ keep.sql                 # 口座の使い方に「貯金（使わない）」を足す
│  └─ pages.sql                # 新しいカード・扶養・税金・設定の入れ物（card_months / card_installments / tax_inputs、settings の扶養の列）
└─ src/
   ├─ main.ts
   ├─ App.svelte           # タブ構成（6タブ）・認証ゲート・起動時に設定読込→シード→描画。分析/年間/楽天は「ふりかえり」(Reports)、支払い/特別費は「そなえ」(Prepare)にセグメントで集約
   ├─ app.css              # デザイントークン＋全コンポーネントのスタイル（iOS調＝グループドカード＋Liquid Glass風）
   ├─ vite-env.d.ts
   ├─ lib/
   │  ├─ supabase.ts       # Supabaseクライアント（鍵はフォールバックで埋め込み済み。§8）
   │  ├─ types.ts          # DB型定義 + DIVISION_LABELS
   │  ├─ month.ts          # 予算月の計算（25日始まり・動的startDay）/ yen / ymd 等
   │  ├─ businessday.ts    # 日本の祝日（2026-2027直書き）＋「引落日が休日なら翌営業日」/ 毎月の次回引落日
   │  ├─ session.ts        # 認証セッションの store
   │  ├─ ics.ts            # iPhone純正カレンダーへの追加（.ics 生成→iOSの「カレンダーに追加」起動）。OAuth/サーバ不要。ShiftCalendar の「この月をカレンダーに追加」で使用
   │  ├─ seed.ts           # 初回サインイン時の初期データ投入（口座・カテゴリ）
   │  ├─ db.ts             # 全テーブルの取得・CRUDヘルパー（ここに集約）。設定の get/save も
   │  ├─ plan/
   │  │  ├─ allocation.ts  #   作り替え§12の計算（純粋関数）：月の区切り・休日・手取り・割り当て・繰り越し・大きな支払いの積立・年のまとめ
   │  │  ├─ allocation.test.ts # 上記の単体テスト（vitest）
   │  │  ├─ home.ts        #   新しいホームの計算（項目・枠・円グラフ・1行入力の読み取り）＋ home.test.ts
   │  │  ├─ cards.ts       #   カードの請求（締め日・見込み・分割リボ）＋テスト
│  │  ├─ fuyou.ts       #   扶養の計算（支給月のセル・あと働ける量・カレンダー）＋テスト
│  │  ├─ tax.ts         #   税金の計算（年末調整・ふるさと納税・住民税。税の決まりは年ごとの RULES）＋テスト
│  │  ├─ cover.ts       #   手元のお金と支払いの計算＋テスト（coverpref.svelte.ts＝印の保存）
│  │  ├─ ui.ts          #   円の表示・数字の読み取りなど
│  │  └─ icons.ts       #   支払いのアイコン（Lucide）
│  ├─ cardcsv.ts        # カードの明細のCSV（楽天・JCB）を読む＋テスト
│  ├─ statement.ts      # 「明細を読み込む」：PDFの種類を見分けて読む＋テスト
   │  ├─ payslip/          # 給与・賞与PDF取込（§6）
   │  │  ├─ types.ts       #   ParsedPayslip 型（kind: salary/bonus 等）
   │  │  ├─ extract.ts     #   pdf.js でテキスト抽出 / 全ページ行復元(extractPdfRows) / 画像化（Safari対応は §8）
   │  │  ├─ parse.ts       #   テキストPDF（えみ様式）パーサ
   │  │  ├─ parseAzure.ts  #   Azure analyzeResult のパーサ（ゆうき給料・賞与）
   │  │  └─ ocr.ts         #   Edge Function payslip-ocr 呼び出し
   │  └─ rakuten/
   │     └─ parse.ts       #   楽天カード請求明細PDFのパーサ＋店名→カード利用カテゴリ自動判定（§6末）
   └─ components/
      ├─ plan/
      │  ├─ HomeMonth.svelte   # 新しいホーム（§12「新しいホーム」）。page='special' で特別費のページ、box で「箱で見る」。PlanIcon.svelte＝色つきアイコン
      │  ├─ Subs.svelte         # サブスクの一覧（カードのページから。§12）
      │  ├─ Watch.svelte        # 減らしたい店（カードのページから。§12）
      │  ├─ Cover.svelte        # 手元のお金と支払い（あまる／足りない。§12）
      │  ├─ Cards / Fuyou / Etc（Load・Accounts・Tax・Prefs）.svelte  # 新しいカード・扶養・その他（§12「新しいほかのページ」）
      │  ├─ Ring.svelte / Sheet.svelte / hm.css  # 円グラフ・下から出る画面・共通の見た目（クラスは hm- で始める）
      │  ├─ plan.css           # 新しい画面の共通の見た目（iPhone純正アプリの作法・セージ）。必ず `:is(.pm, .pm-sheet)` の下に書く＝app.css の共通クラスとぶつけない
      │  ├─ PlanBig.svelte     # 作り替え§12 ③「大きな支払い」：払う日の順に 金額・何月の給料で払うか・積立済み/あと・毎月の積立×回数。追加/編集（年・月・日（空＝未定）・くりかえし・積み立てる・毎月の積立の手入力・前から貯まっていた額・貯金から当てる）・次の分を作る・消す。過去の支払いは折りたたみ。新しい画面を試すとき「そなえ」タブがこれ（ラベル「大きな支払い」）
      │  └─ PlanMonth.svelte   # 作り替え§12 ②「今月」：使えるお金（収入・繰り越し・貯金から）を毎月の支出・大きな支払いの積立に割り当てる。行の編集（予定・実際・割り当て）・一括割り当て・毎月の項目の追加/編集（収入はカテゴリを付けると明細の手取りに置き換わる）・口座の役割・移す額。設定の「新しい画面を試す」（localStorage `yutori_new_ui`）でホームがこれになる
      ├─ Auth.svelte
      ├─ TxIcon.svelte          # 取引の種別/会計区分→色、カテゴリ名→アイコンの色つき丸（食費=食器/電気=雷/水道=雫/家賃=家/携帯=スマホ/保険=盾/ジム=運動/交通=バス/おこづかい=財布/交際=人/日用品=袋/貯金=ブタ/税=レシート 等。Home/Transactions で共用）
      ├─ Home.svelte            # 「今月まるごと」ダッシュボード＝MonthlyBreakdown を表示＋貯金の目標カード
      ├─ Transactions.svelte    # 「給与PDFを取り込む」ボタンあり。行頭に TxIcon。絞り込みに口座フィルタ＋口座別の当月支出サマリ
      ├─ AddTransaction.svelte  # 追加・編集・削除の共通モーダル（支出/収入/振替）
      ├─ Reports.svelte         # 「ふりかえり」タブ。分析/年間/楽天をセグメント(.seg)で束ねる薄い親（選択は localStorage 'reports_sub'）
      ├─ Prepare.svelte         # 「そなえ」タブ。支払い/特別費をセグメントで束ねる薄い親（選択は localStorage 'prepare_sub'）
      ├─ Analysis.svelte        # 「ふりかえり」内
      ├─ Ledger.svelte          # 「ふりかえり」内の「年間」。YearSummary を表示するだけの薄い親（月次はホームへ移動）
      ├─ MonthlyBreakdown.svelte# 今月の費目別 実績/予定（予算）＝**ホームの本体**。ヒーローは「見込みの残り（実績優先・無ければ予定）」＝先の月を選べば収入・支出とも予定で試算になる
      ├─ YearSummary.svelte     # 年間：費目×12予算月。区分行タップで開閉。各セルは実績優先・無ければ予定(薄字)
      ├─ SpecialExpenses.svelte # 「そなえ」内
      ├─ UpcomingPayments.svelte# 「そなえ」内の「支払い」。引落の事前把握（確定額＋引落日＋引落口座）→口座ごとに用意する額
      ├─ FuyouTracker.svelte    # 扶養トラッカー（えみ）。暦年でえみ給料を集計し上限までの残り金額/時間。タブ「扶養」（独立タブのまま）。**シフト→見込みの集計を自分で持つ**（`listShifts`＋`shiftHoursByPay`/`estFor`、見込み合計＝`estimateTotal`＝Σ`estFor`）→ 確定（課税）＋見込みで「あと働ける」を算出。**シフト入力は「📅カレンダーでシフトを入力」ボタンから `ShiftCalendar` を直接開く**（変更時は `reloadShifts` でシフトのみ再取得＝モーダルを閉じない）。**見込みの唯一の表示/編集場所は『月別のえみ給料』リスト**：未受給月をタップ→時間(h/m)入力で手動登録（×時給→`fuyou_overrides`、就労月=支給月-1）／手動上書きが無ければシフト由来（就労月の総時間×時給）を「見込み（シフト ○h）」として自動表示。集計は支給日ベースの暦年なので「今年あと」＝今年12月支給ぶんまで（12月の就労ぶんは翌1月支給＝翌年カウント）。**旧 ShiftPlanner.svelte は撤去**（同じ見込みが2リスト＋2エディタに分かれて操作が複雑だったため、本コンポーネントに一本化）
      ├─ ShiftCalendar.svelte   # シフト入力の月カレンダー（ボトムシート）。日付タップで1日1シフトを登録/編集/削除。**よく使うシフトの1タップ登録**（13:00〜20:30 / 9:30〜17:00 のクイックボタン＝`quick()`が開始/終了をセットして即保存）。休憩は「労働(開始〜終了)が6時間超のとき自動90分／6時間ちょうど以下は休憩なし」＝breakFor()で算出（手入力なし）。1画面に収まる高さ＋背景スクロール固定（body overflow:hidden ＋ .sheet overscroll-behavior:contain）。grid は minmax(0,1fr)＋セルは固定高さ（aspect-ratio はこの環境の grid で崩れる）。空セルは淡色で枠を均一に。**開始/終了は横並び**（各 flex:1・中央寄せ＋左右padding詰めで重ならない）。**時刻は15分刻み**(`step="900"`＝iOSの分ホイールが15分単位)。**削除は編集ヘッダーの小リンク**（保存ボタン横には置かない＝保存はフル幅）
      ├─ PayslipImport.svelte   # 給与・賞与PDF取込のモーダル（レビュー画面）
      ├─ RakutenCard.svelte     # 「楽天」タブ。請求月チップ＋**節約ウォッチ**（減らしたい店の月別合計/前月比/年換算/目標）＋カテゴリ別内訳（店ドリル/分類変更）＋年間サマリ
      ├─ RakutenImport.svelte   # 楽天カード請求明細PDF取込モーダル（カテゴリ別サマリ→請求月単位で登録）
      └─ Settings.svelte        # カテゴリ/口座/予算/定期 + 月の開始日 + 扶養トラッカー設定（時給/上限）+ 貯金の目標 + 口座への配分（予算は『12ヶ月へ一括』可）
```

---

## 3. データモデル（Supabase / Postgres）

詳細は `schema_supabase.sql`。**全テーブルに `user_id` と RLS が設定済み。** 既定は「本人のみアクセス」だが、**世帯共有（えみ専用ログイン）を有効化すると「同じ世帯なら閲覧/編集可」に置き換わる**（`household_members` ＋ `in_my_household()`。§5末「世帯共有」/ `supabase/household_share.sql`）。

- **accounts**（口座）: name, type(cash/bank/credit/emoney), opening_balance(整数・円), color, sort_order, archived, monthly_alloc(毎月この口座へ振り分ける計画額＝配分プラン。**後から追加した列**。`alter table accounts add column if not exists monthly_alloc integer;`。未追加でも未設定として動作)
- **categories**（カテゴリ）: name, division(会計区分), parent_id, color, icon, sort_order, archived, goal_amount(貯金の目標額＝貯蓄カテゴリ用。**後から追加した列**。`alter table categories add column if not exists goal_amount integer;`。未追加でも目標未設定として動作)
- **transactions**（取引）: date, amount(整数・円・正の値), type(expense/income/transfer), category_id, account_id, to_account_id(振替先), person, memo, source(manual/recurring/csv/ocr), needs_review
- **recurring_rules**（定期）: name, amount, type, category_id, account_id, cycle(monthly/weekly), day_of_month, weekday, start_date, end_date, active, memo
- **budgets**（予算）: category_id, period_month('YYYY-MM'), amount。`unique(user_id, category_id, period_month)`。**予算＝その月の「予定額」として「収支」タブ（月次・年間）に表示し、実績が入ると置き換える**（`db.ts` の `listBudgetsForYear`/`setBudgetAllMonths`＝年12ヶ月へ一括）。
- **special_expenses**（特別費）: name, year, planned_month(1-12), budget_amount, actual_amount(null=予定), is_reserved(積立対象か), transaction_id
- **settings**（設定・1行）: month_start_day(既定25), currency('JPY'), emi_hourly_wage(既定1180), emi_year_cap(既定1230000=扶養トラッカーの年間上限。123万円＝会社の扶養手当の条件。2026年に103万円から変更), emi_month_hours(既定82=1か月の上限の時間)。**アプリで使用中**（§4）。emi_* は後から追加した列（既存DBは `alter table settings add column if not exists ...`。未追加でも既定値で動作）。**世帯共有時は世帯で1行＝owner の行を共有**（`getSettings`/`saveSettings`/`saveFuyouConfig` は `limit(1)` で単一行を読み、更新は既存行の `user_id` を対象にする＝えみが変えても owner 行を更新し2行に増えない）。
- **payslip_details**（給与明細の追加項目・扶養トラッカー用）: person, pay_date, gross, taxable(課税支給額), commute(通勤手当), work_minutes(総労働時間・分), transaction_id。給与取込時に保存（`unique(user_id, person, pay_date)`＝再取込で更新）。**後から追加した表**。未作成でもアプリは動く（扶養タブは総支給のみ表示・取込時の保存は黙ってスキップ＝`listPayslipDetails`/`upsertPayslipDetail` がフォールバック）。
- **rakuten_transactions**（楽天カード明細・**家計簿本体とは別管理**の分析用）: use_date, merchant(利用店名), amount(利用金額), person(本人/家族), category(カード利用カテゴリ・自動判定&編集可), statement_month('YYYY-MM'＝請求月)。「楽天」タブで使用。**後から追加した表**。未作成でも空表示で動く（`listRakutenTx`）。請求月単位で置き換え（`replaceRakutenStatement`＝再取込で重複しない・手直し済みの店カテゴリは引き継ぐ）。固定費の二重計上を避けるため本体 transactions には入れない。
- **scheduled_payments**（支払い予定・引落の事前把握）: name, amount(確定額/予定額), due_date(単発の引落日・null可), due_day(1-28＝毎月くりかえしの引落日), account_id(引落口座), category_id, status(planned/confirmed/paid), memo。「支払い」タブで使用。**後から追加した表**。未作成でも動く（取得は空配列フォールバック＝`listScheduledPayments`。追加時のみ要作成）。`due_day` があれば毎月くりかえし（`businessday.ts` の `nextMonthlyDue` で次回引落日を休日補正して表示）、無ければ `due_date` の単発。既存表には `add column if not exists due_day` ＋ `due_date drop not null`。
- **household_members**（世帯メンバー・**世帯共有/えみ専用ログイン用**・後から追加した表）: user_id(PK), household_id, person('ゆうき'/'えみ'＝表示の出し分け用), role('owner'/'member')。**ゆうき/えみ が別ログインで同じ家計データを共有**するための表。RLS は `my_household_id()`/`in_my_household()`（**security definer**で自己参照の無限再帰を回避）を使い、各データ表のポリシーを「本人のみ」→「同じ世帯なら閲覧/編集可」に置換する。**未作成（移行前）でもアプリは動く**＝`getMyMembership` が null を返し、単一ユーザー・全画面表示で従来どおり。作成・連携・ロールバックは `supabase/household_share.sql`（§5末）。

- **shifts**（えみの予定シフト・**扶養計画/見込み用**・後から追加した表）: work_date(就労日), start_min/end_min(0時からの分), break_min(休憩分), person('えみ'), memo。**見込み課税収入＝Σ(時間)×時給**の元。**将来の Google カレンダー連携（方式2 ワンタップ同期）でもこの shifts を使う**。RLS は世帯共有。未作成でも空配列フォールバック。適用は `supabase/shifts.sql`。
- **fuyou_overrides**（見込み額の手動上書き・後から追加した表）: person, work_month('YYYY-MM'＝就労月), amount(見込み課税額)。シフトからの自動見込みを手で上書きする（残業・早上がりのズレ調整）。`unique(user_id, person, work_month)`。`setFuyouOverride` は世帯内の既存行を更新（0/null で削除＝自動に戻す）。未作成でも動く。

- **作り替え§12（割り当て）で足したもの**（`supabase/plan.sql`。未適用でも動く）:
  - `scheduled_payments` ＝**毎月の項目の決まり**として使う：`direction`（out=支払い / in=収入）・`sort_order`・`active`。`due_day` は 1-31（その月に無い日は月末）。`due_day` も `due_date` も空＝**予算だけ**（食費など）。
  - `special_expenses` ＝**大きな支払い**として使う：`due_day`（空＝日にち未定）・`repeat`（once/yearly/every2y）・`monthly_amount`（毎月の積立の手入力・空＝自動）・`saved_opening`（前から貯まっていた額）・`account_id`。
  - `accounts`：`role`（normal / salary＝給料の受け取り / savings＝割り当てに使える貯金）・`balance`・`balance_date`。
  - **plan_lines**（新）：月（`period_month`='YYYY-MM'＝25日始まりの月）×項目（`kind`=payment→`payment_id` / big→`special_id`）の `planned`（空＝決まりの額）・`actual`（空＝まだ）・`allocated`（空＝未割り当て）。同じ月・同じ項目は1行（`savePlanLine` が世帯内の既存行を更新）。
  - **fund_uses**（新）：口座のお金を使った記録。`special_id` 空＝その月の使えるお金に足す／あり＝その大きな支払いの積立に当てる。
  - 使えるお金の収入は**給与明細の取引から手取りを計算**（`netIncomes`：source='ocr' を日付×人でまとめ 収入−控除。同じ日の給料とボーナスは控除を額の比で分ける）。繰り越し・積立済みは保存せず計算する。

### 会計区分（division）
`income`（収入）/ `tax`（税金・社保）/ `saving`（貯蓄）/ `fixed`（固定費）/ `variable`（変動費）

---

## 4. 重要な設計判断・規約（必ず守る）

- **金額は整数（円）** で保持・計算する。小数を使わない。
- **enum は文字列 + CHECK制約**（DB側）／TypeScript の union 型（アプリ側）で表現。
- **予算月は「25日始まり（既定）」**。`src/lib/month.ts` 参照。
  - 「M月の予算月」= M/25〜翌月24日。ある日付の予算月は `budgetMonthOf(date)`、範囲は `budgetMonthRange(year, month)`。
  - **開始日は動的**: `MONTH_START_DAY` 定数は廃止。`getMonthStartDay()` / `setMonthStartDay()` を使う。App 起動時に `settings.month_start_day` を読んで `setMonthStartDay` する。`budgetMonthOf/budgetMonthRange` は `startDay` を任意引数で受け（既定＝現在値）。設定画面で変更すると保存＋`location.reload()` で全画面再集計。
- **貯蓄は「先取り」として取引で記録**する（division=saving のカテゴリへの支出扱い）。専用テーブルは作らない。
- **人タグ**は transactions.person に文字列で持つ（'ゆうき' / 'えみ' / null）。給料・貯金・おこづかいの区別に使用。
- **振替**は type='transfer' で account_id(移動元)＋to_account_id(移動先)。**入力UIあり**（AddTransaction の種別トグル「振替」）。集計（収支/分析/年間）では振替を除外する。
- **データ操作は必ず `src/lib/db.ts` のヘルパー経由**で行う（直接 supabase を叩かず、ここに追加する）。
- **将来のSwiftData移行を楽にする**: IDはUUID文字列、日付はISO文字列、金額は整数、リレーションはID参照、ロジックはUIから分離、データはJSONで丸ごと出せる状態を保つ。
- **給与/賞与の計上月**（§6）: 給料=支給日の予算月（25日払いが休日で22〜24日に前倒しされたら25日に補正）。賞与=その月の25日に補正（同月の25日給料と同じ予算月にする）。いずれもレビュー画面で手修正可。

---

## 5. 完了していること（実装済み機能）

- **認証**（Auth.svelte）: メール＋パスワード。RLSで本人のデータのみ（**世帯共有を有効化すると同じ世帯で共有**＝§5末「世帯共有」）。
- **初回シード**（seed.ts）: 初サインイン時、カテゴリが空なら口座（現金/銀行/クレカ）と Excel由来のカテゴリ一式（ゆうき給料/えみ給料/ボーナス/各税・保険/各固定費/各変動費 等）を自動投入。**世帯共有時、えみ（member）ではシードしない**（世帯データと重複するため。`App.boot` が `membership.role` で判定）。
- **タブナビ**（App.svelte）: **6タブ**＝ホーム / 取引 / **ふりかえり** / **そなえ** / **扶養** / 設定（id: home/tx/reports/prepare/fuyou/settings）。9→6に整理済み：**ふりかえり**(Reports)＝[分析｜年間｜楽天]、**そなえ**(Prepare)＝[支払い｜特別費] をセグメント切替で束ねる（各画面はそのまま再利用、サブ選択は localStorage 保持）。**扶養は独立タブのまま**。月次内訳はホームに集約済み。起動時に設定読込→（membership判定）→シード→描画をゲート。**ログイン中のユーザーで表示タブを出し分け**（`getMyMembership` の `person`・`tabIds` を `$derived`）：**えみ＝[扶養(トップ)/ホーム/取引/設定]** のシンプル表示（ふりかえり・そなえを隠す＝**楽天も非表示**）、**ゆうき＝6タブ全部**。**未連携（person判定不可）は全タブ＝従来どおり**（移行前でも無改修で動く）。世帯共有の有効化手順は§5末。
- **ホーム＝今月まるごとダッシュボード**（Home.svelte）: 予算月を切替えながら、**今月の残り（実績）＋「予定どおりなら」の予定残り**、**収入の内訳**、**支出の内訳（区分×費目、実績/予定）**、**特別費（その月の臨時支出・special_expenses から planned_month 一致分）** を1画面で表示（＝MonthlyBreakdown をそのまま表示）。その下に**貯金の目標カード（達成率バー）**。特別費も見込み支出・見込み残りに含める（実績優先・無ければ予定）。Excelの月シートの代替で、イレギュラーな支出が入ると実績の残りが予定残りから下がるのが一目でわかる。**日次の手入力グリッドは作らない**（オーナーは使わないため）。
- **取引**（Transactions.svelte）: 予算月切替、絞り込み（種別/カテゴリ/人/**口座**）、日付グループ、行タップ編集、**給与PDF取込ボタン**。振替は「口座A→口座B」表示・日次集計から除外。各行のサブに口座名も表示。**口座フィルタ選択中はその口座の当月支出合計をサマリ表示**（楽天カード等の「分離管理」＝③に対応。`listTransactions` の `accountId` フィルタ）。
- **入力／編集／削除**（AddTransaction.svelte）: 支出/収入/**振替**。振替は移動元/移動先口座を選択。
- **分析**（Analysis.svelte）: カテゴリ構成ドーナツ、固定費vs変動費、直近6ヶ月推移、曜日別支出（すべて type='expense' 集計＝振替は自動除外）。
- **予実ビュー（予算を『予定額』として実績で上書き）**: Excelの「各月シート」＋「収支表」の代替。**予算を予定額として使い、実績があれば実績・無ければ予定（薄字）で表示**（＝事前に予定を入れておき支出登録で置き換え）。**月次はホーム**（MonthlyBreakdown）、**年間は「ふりかえり」タブの「年間」**（YearSummary）に分かれている。
  - **月次（＝ホーム本体・MonthlyBreakdown.svelte）**: 予算月を切替、費目別に **実績／予定（予算）** を区分ごとのカードで表示。予定超過は赤＋進捗バー。ヒーローは **「見込みの残り」＝Σ(実績優先・無ければ予定)** で収入・支出とも算出（＋「確定(実績)」を併記）。**先の月を選べば収入も支出も予定で埋まり3〜6ヶ月先の試算になる**（収入の予定額が肝）。
  - **年間（YearSummary.svelte / 「ふりかえり」タブ内・Ledgerが薄く包む）**: **費目×12予算月**のマトリクス。区分行をタップで開閉（既定で固定費・変動費を開く）。各セルは実績優先・無ければ予定(薄字`.est`)。区分小計・支出計・収支も実績＋予定で算出。1クエリ取得＋文字列境界比較で月振り分け（TZ非依存）。
  - 予定額（予算）の入力は2か所：**①ホームで費目をタップ→その月の予定額を即編集**（`setBudget`/`setBudgetAllMonths`。12ヶ月一括チェックつき）。**②設定タブの「予算」**（月を◀▶で切替、対象は **収入＋固定費＋変動費** を区分ごとに表示）。**`12ヶ月へ一括`チェック（既定ON）で入れた額をその年の1〜12月へ一括反映**（給料・固定費向け。`setBudgetAllMonths`。0以下で削除）。チェックを外せばその月だけ（ボーナスや7月の水道など臨時の予測）。**収入に予定額を入れると先の月の収入見込みが出る＝試算が成立**。
- **特別費**（SpecialExpenses.svelte）: 年切替、年間合計と毎月の積立目安、月別一覧、追加/編集/削除。
- **支払い予定**（UpcomingPayments.svelte / タブ「支払い」）: 請求額が**確定してから引き落とされるまで**にキャッシュを用意するためのビュー。各支払いを **金額＋引落日＋引落口座** で登録。**毎月くりかえし（due_day）**と**1回だけ（due_date）**を選べ、くりかえしは**引落日が土日祝なら翌営業日**に補正して次回引落日を表示（`businessday.ts`、祝日は2026-2027直書き）。**口座ごとに「用意する額（合計）＋最短引落日」**を集計表示し、引落日順リストで「あと○日／○日超過」を表示。くりかえしは常に次回分を表示（状態管理なし）、単発は引き落とし後に「支払済」で合計から外す（`db.ts` の `listScheduledPayments`/`upsertScheduledPayment`/`setScheduledStatus`、`scheduled_payments` テーブル。未作成でも空表示で動く）。Excelの口座色分け（緑=ゆうちょ/青=SBI/赤=楽天/黄=現金）に対応した「どの口座から引き落ちるか」をここで管理。初期口座は汎用（現金/銀行/クレカ）なので、実口座（ゆうちょ/住信SBI/ゆうき楽天/えみ楽天）はSQLで追加して紐づけ。
- **貯金の目標＆進捗**: `categories.goal_amount`（貯蓄カテゴリの目標額）を設定でき、ホームの「貯金の目標」カードに **累計(=その貯蓄カテゴリへの全期間の支出)/目標＝達成率** をバー表示（`db.ts` の `setCategoryGoal`/`sumSavingByCategory`）。目標の設定は設定タブの「貯金の目標」カード。列未追加でも動作（目標未設定扱い）。Excel由来の目標例: 防衛費80万/特別費30万/ゆうき貯金12万/えみ貯金12万。
- **扶養トラッカー**（FuyouTracker.svelte / タブ「扶養」）: えみが夫の扶養を外れないよう、**暦年(1〜12月)・支給日ベース**で `category='えみ給料'` の収入を集計。**ヒーローカード**（数字/ITが苦手な妻向けにシンプル化）: **信号（緑〜79% / 黄80〜95% / 赤96%〜）＋メッセージ**（緑「まだまだ大丈夫」/ 黄「そろそろ気をつけてね」/ 赤「もうギリギリ」、超過時のみ「超えちゃった」）。その下に **「今年あと」「1ヶ月あたりあと」** × **[時間 / 金額]** を**固定サイズ62pxの4タイル**（Lucide: clock=時間=緑 / banknote=金額=青。折り返さず常に同サイズ）。進捗バー＋「○万円まで○%」。超過時はタイル0表示＋「上限を○超えています」。`1ヶ月あたり`＝**今年の残り枠 ÷「まだ予定が入っていない月数」**（＝実績も見込みも無い未来の月。`openMonths`。見込みを入れた月はもう残り枠から差し引かれているので分母から外す＝本当に空いている月あたりの目安。例: 6〜8月に見込みを入れたら9〜12月の4ヶ月で割る）。`openMonths===0` は0表示。**「今年あと」の合計は従来どおり 上限−（確定＋見込み）**。明細（課税支給額・総支給・通勤手当・総労働時間・着地見込み）は**別カード**。月別（社保の月8.8万ライン警告つき）も表示。色トークンは `app.css` の `--fy-*`（ダーク対応）、スタイルは `.fy-*`。**上限判定は課税支給額（通勤手当を除く＝103万手当・税の正しい基準。`課税支給額＝総支給−通勤手当` で算出。明細の課税支給額は年内累計なので使わない）**で、**総支給（通勤手当込み）も併記**。さらに `payslip_details` から **通勤手当の合計・総労働時間の合計（週平均h／20時間接近で警告）** も蓄積表示。**年末調整還付（category=null）は報酬でないため集計対象外**。時給・年間上限は `settings.emi_hourly_wage/emi_year_cap`（設定タブで変更可、`db.ts` の `getFuyouConfig/saveFuyouConfig`。列未追加でも既定値で動作）。集計は暦年なので**予算月(25日始まり)とは別軸**。
  - **シフト・見込み（FuyouTracker.svelte に一本化／扶養タブ内）**: えみが**シフト（就労日＋開始/終了/休憩）を `ShiftCalendar` で入力**すると、**就労月ごとの見込み課税収入＝Σ時間×時給**を FuyouTracker が算出（`shiftHoursByPay`/`estFor`。`fuyou_overrides` で**手動上書き可**＝残業・早上がりの調整、上書きは『月別のえみ給料』のタップ編集で）。**支給は就労月の翌月末**なので、pay-month p の見込みは work-month(p-1) のシフトから出し、**実給与が入った月は見込みを0**（`estFor` が `grossM[p-1]>0` で0を返す）にして二重計上しない（`db.ts` の `listShifts/upsertShift/deleteShift/listFuyouOverrides/setFuyouOverride`）。FuyouTracker は **確定（課税）＋見込み（=`estimateTotal`）** をヒーローの「あと働ける 円/時間」に反映（明細に「確定／見込み／合計」を併記）。**※旧 ShiftPlanner.svelte は撤去**＝見込みの表示/編集は『月別のえみ給料』に一本化（操作の二重化を解消）。これで**毎月10日のシフト提出時に「上限まであと何時間/円 働けるか」**が分かる。**未受給でも金額が分かっている給料（例：5月就労ぶんを6/30受給）を見込みで先に織り込める**。確定シフトは `ShiftCalendar` の「📅 この月をiPhoneカレンダーに追加」(.ics) で iPhone 純正カレンダーへ（→TimeTree は端末カレンダー表示で映る。§7）。`shifts`/`fuyou_overrides` 未作成でも見込み0で動く（SQL: `supabase/shifts.sql`）。
  - **壁の整理（重要）**: ①**103万円**＝夫の会社の扶養手当（¥1万/月）の条件で最も低い壁→これが既定の管理ライン。②106万円＝社保の賃金要件だが**2026年10月に撤廃**。③123万円＝えみ本人の所得税（2025年改正で103→123万）。④130万円＝社保の被扶養者認定。**103万を守れば②③④も自動でクリア**。
  - **2026年10月の制度変更**: 社保の賃金要件(月8.8万)が撤廃され、51人以上の勤務先では「**週の所定労働時間20時間以上**」だけで社保加入＝金額では決まらなくなる。えみの勤務先(サーティーンストラット)は200〜400名で常に該当するため、以降は**週20時間未満かどうかが社保扶養の唯一の鍵**。手当(103万)とは別軸なので、上限到達だけでなく週20時間も意識する（UIにも注記済み）。
- **口座への配分（配分プラン）**: `accounts.monthly_alloc`（毎月どの口座へいくら振り分けるかの計画額）を設定でき、設定タブの「口座への配分」カードで口座ごとに入力＋**合計**を表示（手取りに合わせる目安。`db.ts` の `setAccountAlloc`）。Excel由来の例: ゆうちょ/SBI/ゆうき楽天/えみ楽天/現金などへ配分。列未追加でも動作（未設定扱い）。**②口座振り分け**に対応。
- **楽天カード分析**（RakutenCard.svelte / RakutenImport.svelte / タブ「楽天」）: 楽天カードの「ご利用代金請求明細書PDF」を取り込み、**何にいくら使ったか**を**カテゴリ別（＋店ドリルダウン）・請求月別・年間**で見る。**家計簿本体とは別管理**（`rakuten_transactions` テーブル。固定費の二重計上を避けるため transactions には入れない）。取込：`extractPdfRows`（pdf.js で全ページを位置から行復元）→ `rakuten/parse.ts`（明細パース＝支払方法の「N回」を除去してから利用金額を拾う／店名キーワードでカード利用カテゴリを自動判定。§8の行崩れ対策）→ レビュー→ **請求月単位で置き換え保存**（再取込で重複しない・手直し済みの店カテゴリは引き継ぐ）。タブでは請求月チップ＋カテゴリ別内訳（タップで店明細、店タップで分類変更＝`updateRakutenCategoryByMerchant`）＋年間サマリ（カテゴリ別 合計/月平均）。カテゴリは `RAKUTEN_CATEGORIES`（食・カフェ/娯楽・サブスク/レジャー・旅行/交通/買い物/通信・公共/健康・会費/チャージ・電子マネー/その他。**固定9カテゴリで、`RULES` とは独立に定義**）。実データ検証で2026年1〜6月の6請求月（1月¥223,226/2月¥187,379/3月¥318,031/4月¥220,423/5月¥265,094/6月¥257,195）が請求額と一致。**未作成でも空表示**（`alter`不要、要 `create table rakuten_transactions`）。
  - **自動分類ルール（`parse.ts` の `RULES`・`categorize`）**: 店名キーワードの**部分一致**で判定（上から順・最初に一致したものを採用）。明細は「楽天ＳＰ　」やPayPayの「ﾍﾟｲﾍﾟｲ*」が前置され、表記が半角ｶﾅ/全角まちまちなので**“店名そのもの”のキーワード**で判定する。**旧 `ﾍﾟｲﾍﾟｲ→チャージ` の一括判定は誤分類（例: 鬼酔/キズイがチャージ扱い）のため廃止**。特定店は総称ルールより前に置く（例: 自販機/Coke ON＝`ｺ-ｸｵﾝ`は`APPLE`より先、`ｲｵﾝｼﾈﾏ`は`ｲｵﾝ`より先、近鉄百貨店`ｷﾝﾃﾂﾋﾔﾂｶﾃﾝ`は`ｷﾝﾃﾂ`より先）。オーナー指定の特例: **アグヘアー(美容室)→健康・会費**、鬼酔(定食屋)→食・カフェ。店名が読めない「楽天ＳＰ　楽天ペイ加盟店」等は**その他**。ルールは6ヶ月の実データで検証済み（`scratchpad` の verify スクリプト）。新しい店が増えたら `RULES` にキーワードを足す。
  - **再取込での再分類（`replaceRakutenStatement(month, items, recategorize=false)`）**: 既定は手直し済みカテゴリを引き継ぐが、取込モーダルの**「自動分類でやり直す」チェック**（`recat`・選択は localStorage 保持）を入れると `recategorize=true` で**引き継ぎを無効化し最新ルールで全件上書き**する。**`RULES` を更新したら、このチェックを入れて各月を取り込み直すと反映される**（チェック無しの普通の再取込では旧カテゴリが残るので注意）。
  - **節約ウォッチ（RakutenCard.svelte）**: 「減らしたい店」をグループ（ラベル＋キーワード配列＋任意の月目標）で登録し、**選択中の請求月の合計・回数・前月比（減ると緑▼）・年換算・目標バー**を請求総額のすぐ下に大きく表示。既定は **コンビニ/スタバ/DMM**。設定は **localStorage（`rk_watch`）保持**（端末ごと。集計対象の `rakuten_transactions` は Supabase 同期）。「編集」でグループの追加/削除・キーワード・目標を変更でき、「既定に戻す」も可。マッチは `merchant.includes(keyword)`（部分一致）。**支出データには手を入れない**＝既存明細の見せ方を変えるだけの軽量機能。
- **設定**（Settings.svelte）: カテゴリ/口座/**予算（固定費・変動費。『12ヶ月へ一括』チェックで年内全月へ）**/定期の管理 ＋ **月の開始日**（settings.month_start_day を変更可）＋ **扶養トラッカー設定**（えみの時給・年間上限）＋ **貯金の目標**（貯蓄カテゴリの目標額）＋ **口座への配分**（配分プラン）。
- **給与・賞与PDF取込**（§6）: えみ=テキストPDF、ゆうき給料・賞与=スキャン+Azure OCR。
- **PWA**: ホーム画面に追加可（manifest/アイコン/Service Worker）。アプリシェルはオフラインでも起動（データ表示/入力はオンライン必須）。
- **世帯共有（えみ専用ログイン）**: ゆうき / えみ が**別々のログイン**を使いつつ、家計データは**世帯で1つを共有**する（えみも閲覧＋入力できる＝読み書き可）。既存データは ゆうき 所有のまま、RLS を「本人のみ」→「同じ世帯なら閲覧/編集可」へ置換するだけ（**列追加・データ移行なし**）。仕組みは `household_members` ＋ `in_my_household()`（§3）。アプリは `getMyMembership` で**ログイン中が誰かを判定**し、**えみは扶養トップのシンプル表示／ゆうきは全タブ**（§5タブナビ）。`settings` は世帯で1行（owner 行を共有）。
  - **有効化手順（オーナーが Supabase で実行・本番DB）**: `supabase/household_share.sql` 参照。①「1) 仕組み」「2) RLS 置換」を SQL Editor で実行（**いつでも安全**＝ゆうきの見え方は従来どおり）→ ②**えみがアプリで「アカウントを作る」→メール確認→サインイン**→ ③「3) 連携」の `YUUKI_EMAIL`/`EMI_EMAIL` を実メールに書き換えて実行（ゆうき=owner / えみ=member を同じ世帯に登録＋えみが連携前に自動投入した初期データを掃除）。**注意：えみは連携(③)まで入力しない**（③が初期データの重複を消すため）。元に戻すは同ファイル「9) ロールバック」。
  - **RLS の要点（落とし穴対策）**: `my_household_id()`/`in_my_household()` は **`security definer`＋`set search_path=public`**。`household_members` を参照するポリシーを通常権限で書くと**無限再帰エラー**になるため、definer 関数で RLS をバイパスして判定する。各表ポリシーは `using/with check = ( user_id = auth.uid() or in_my_household(user_id) )`（**自分の行 or 同じ世帯**。前段の `user_id = auth.uid()` で**未連携でも自分の行は必ず見える**＝移行直後やロールバック後の事故防止）。アプリ側は **`household_members` 未作成でも `getMyMembership` が null で従来動作**するため、アプリ変更を先にデプロイしてOK（SQL は後追いで安全）。

## 6. 給与・賞与PDF取込 ＆ Azure OCR（重要・実装済み）

取引タブ →「📄 給与PDFを取り込む」→ PayslipImport.svelte（モーダル）。**自動保存はしない。必ずレビュー画面で確認→登録。**

### フロー
1. PDF選択 → `lib/payslip/extract.ts`（pdf.js）でテキスト層の有無を判定。
2. **テキストあり**（えみ＝有限会社サーティーンストラット様式）: `parse.ts` で即パース → レビュー。
3. **テキストなし＝スキャン**（ゆうき給料/賞与＝ビズライフエージェント様式）: 「☁️クラウドOCRで読み取る」→ `extract.ts` の `renderPdfFirstPage` で画像化 → `ocr.ts` が Edge Function `payslip-ocr` を呼ぶ → Azure Document Intelligence（prebuilt-layout）→ `parseAzure.ts` で項目抽出 → レビュー。
4. 確定で **総支給＝収入1件**（カテゴリ: えみ給料/ゆうき給料/賞与は「ボーナス」）＋ **各控除＝tax区分の支出**（健康保険/子育支援金/厚生年金/雇用保険/住民税/所得税。同じ口座から。対応カテゴリが無ければ税区分で自動作成＝`ensureCategory`）を登録。`source='ocr'`。重複（同日同額）警告・差引支給額の不一致警告あり。給料(salary)は併せて **`payslip_details`**（通勤手当・総労働時間。`parse.ts` が `通勤手当` と `総労働時間`(HH:MM→分) を抽出）も保存し、扶養トラッカーの蓄積に使う（レビュー画面で確認・手修正可）。
   - **再取込は置き換え（二重登録防止）**: 各取引の memo に識別マーカー `#ps:person:payDate:kind` を付け、保存前に `deleteOcrPayslipTx` で「同マーカー or 旧（マーカー無し）の同人・同日OCR取引」を削除してから入れ直す。これで同じ明細を再取込しても重複しない（旧データの掃除も兼ねる）。
   - **課税支給額は取り込まない**: 明細の「課税支給額」は**年内累計**（前月までを含む）なので合算すると過大になる。扶養タブでは **課税支給額＝総支給−通勤手当** で月次算出する（`parse.ts` の `taxable` は null 固定）。

### パーサのポイント（実データで検証済み）
- 控除の内訳は **Azureの表(tables)のセル**から取る（ラベルの真下＝行+1・同列）。本文(content)はラベルと値が離れるため誤対応する。小計（社会保険料計）・課税対象額・控除合計は内訳に含めない。拾う控除は `parseAzure.ts` の `dedDefs`（健康保険/**子育支援金**/厚生年金/雇用保険/住民税/所得税）。**子育支援金＝2026年開始の「子ども・子育て支援金」**（健保と別枠で控除。実害あり・対処済み：これを拾わないと控除合計より368円等ぶん過少になり「差引支給額が一致しません」の誤警告が出る＝ゆうき2026-07明細で発生）。新しい控除項目が明細に増えたら `dedDefs` に追加する。seedの税カテゴリにも `子育支援金` を追加済み。**既存DBで未作成の控除カテゴリは、取込時に `PayslipImport.save()` が `ensureCategory(label, 'tax', uid)` で税区分カテゴリを自動作成して紐づける**（＝「未マッチ：区分なし」を解消。正の控除のみ対象。還付＝マイナス控除は収入扱いで対象外）。テキストPDF側(`parse.ts`＝えみ様式)は控除合計のみを1件で使うため内訳変更の影響なし。
- 合計（総支給額/差引支給額）は本文から。差引支給額は表からも拾う（賞与は本文で値が隣接しない）。
- OCRがカンマを `.` と誤読することがある → `.` `,` 両方を桁区切りとして除去。
- 支給日の和暦: `令和N年` → 西暦 2018+N。賞与は `令和` 省略のことがあり、1〜2桁年は令和とみなす。
- 計上月の補正は §4 のルール（給料=25日前倒しsnap、賞与=同月25日snap）。元の支給日はメモに残す。
- **年末調整の還付（マイナス控除）対応（えみ様式・実データで検証済み）**: 12月分などで `控除合計` が**マイナス**（例: 年調過不足税額 `-5,230` ＝還付）になる。`parse.ts` の数値判定は符号（`- − ▲ △`）を許可し、マイナスの控除合計も拾う（旧 `/^[\d,，]+$/` だと拾えず還付が消え、差引支給額と不一致の誤警告が出ていた）。**マイナス控除は還付なので PayslipImport の `save()` で金額を正にして type=income（収入）として登録**する（控除＝支出のまま負数にすると `amount>0` 制約に反するため）。これで計算 net＝総支給−控除合計＝振込支給額となり警告も出ない。収入はカテゴリnullでも年間ビュー等で income 区分に集計される。

### Azure 構成（オーナーが用意済み）
- リソース: Azure **Document Intelligence**（F0 無料枠＝月500ページ）。
- Edge Function `supabase/functions/payslip-ocr/`（Deno）: 画像を受けて Azure を呼び `analyzeResult` を返す。**Azureキーはここ（サーバー側）だけが持つ**。JWT検証ありで本人のみ。
- シークレット（Supabase Edge Functions の Secrets）: `AZURE_DI_ENDPOINT` / `AZURE_DI_KEY`（任意: `AZURE_DI_MODEL`=prebuilt-layout, `AZURE_DI_API_VERSION`=2024-11-30）。手順は `supabase/functions/payslip-ocr/README.md`。

---

## 7. 未完了・残作業（優先度の目安つき）

### 高（実用性に直結）
1. **CSV取込**: 銀行/カードの明細CSVを取り込み、`needs_review=true` 付きで transactions に登録。カードごとにフォーマットが異なるためパーサーを種類別に。レビュー画面は PayslipImport の作りが参考になる。

### 中（機能拡充）
- **シフト→iPhone純正カレンダー（.ics・実装済み）**: `ShiftCalendar` の **「📅 この月をiPhoneカレンダーに追加」** ボタンで、その月のシフトを `.ics`（`src/lib/ics.ts`）にして iOS の「カレンダーに追加（すべて追加）」を起動（**OAuth/サーバ不要**）。時刻は TZ 指定なしのフローティング＝端末ローカル(JST)。`UID=sh+uuid@yutori`、`SUMMARY=バイト`。**Googleカレンダーは使わない**（オーナーは iPhone 純正カレンダー利用のため。当初の Google OAuth 案＝`gcal.ts` は廃止）。TimeTree は「端末カレンダー表示」で純正カレンダーを映せる。※ワンショット追加なのでシフト変更時の再追加は重複の可能性あり（要実機確認）。将来：自動更新が要るなら webcal/.ics 購読（Edge Function でフィード配信・反映は数時間遅れ・読み取り専用）も選択肢。
2. **汎用レシートOCR**: 給与明細OCRは実装済み（Azure）。店舗レシートからの金額・店名・日付抽出は未。Azure を流用するか Tesseract.js。
3. **完全オフライン入力＋同期**: 現状PWAは「インストール可＋アプリシェルのオフライン起動」まで。圏外で入力→オンライン復帰時に同期、は未実装（IndexedDBの保留キュー＋同期で大きめ）。
4. ~~**データのエクスポート/バックアップ**: 全データを JSON で書き出す~~ → **実装済み**（設定タブ「データ」→「⬇️ データを書き出す」＝`db.ts` の `exportAllData` が全テーブルをRLS本人ぶんだけ取得し1つのJSONでダウンロード。バックアップ＋貯金相談での共有用）。
5. **定期の週次対応**: スキーマは cycle='weekly'/weekday を持つが入力フォームは毎月のみ。週次UIと計上ロジックを追加。

### 低（任意・運用）
6. **セキュリティ強化（要確認）**: Supabase の Authentication で「新規サインアップ」をオフにする（オーナーのログインは作成済み）。未対応なら推奨。
7. **将来のApple移行**: SwiftUI + SwiftData + CloudKit + Apple Watch（別フェーズ）。§4 の規約を守っていれば移行が楽。

---

## 8. 既知の注意点・落とし穴

- **pdf.js は Safari で要注意（実害あり・対処済み）**: `src/lib/payslip/extract.ts` は次の3点で Safari 対応している。崩すと iPhone で取込が壊れる。
  1. **legacy ビルドを使う**（`pdfjs-dist/legacy/build/...`）。
  2. **ワーカーは Vite の `?worker` でバンドルし `GlobalWorkerOptions.workerPort` に渡す**（`?url` で生URLを渡すと「Importing a module script failed」になる）。
  3. **`ReadableStream` の async iterator をポリフィル**（Safariは `for await...of ReadableStream` 未対応で、pdf.js の `getTextContent` が落ちる＝"undefined is not a function"）。
  4. **`task.destroy()` は必ず `await` する**（待たずに続けて次のPDFを開くと「the worker is being destroyed」で時々失敗する。「明細を読み込む」は同じPDFを2回開くので起きた）。
- **日本語PDF（CIDフォント）のテキスト抽出には CMap が必須（実害あり・対処済み）**: 楽天カード明細など日本語PDFは CID フォントで、pdf.js に **`cMapUrl` + `cMapPacked:true`** を渡さないと `getTextContent` が**空**を返す（半角ｶﾅが出ず、楽天明細が「読み取れませんでした」になる／警告 "Ensure that the `cMapUrl` API parameter is provided"）。`vite.config.ts` の `pdfCmaps` プラグインで `node_modules/pdfjs-dist/cmaps` を **dist/cmaps** へコピー＆開発時も `/cmaps/` で配信し、`extract.ts` が `cMapUrl = import.meta.env.BASE_URL + 'cmaps/'`（＝`/budget-tracker/cmaps/`）を全 `getDocument` に渡す。cmaps(1.7MB) はリポジトリに含めずビルド時コピー。
- **スキャン画像PDFのデコードには pdf.js の WASM が必須（実害あり・対処済み）**: pdf.js **v6** は白黒スキャン画像（**JBIG2 / CCITTFax** 等の圧縮）のデコードを **WebAssembly** で行う。`getDocument` に **`wasmUrl`** を渡さないと画像がデコードできず、`renderPdfFirstPage` の canvas が**白紙**になり、複合機（例: RICOH IM C3510）スキャンの給与明細を画像化→Azure OCR しても **中身が空**（レビュー画面が全項目カラ・様式 azure-layout だけ表示）になる（警告 "Ensure that the `wasmUrl` API parameter is provided" / "Jbig2Error: JBig2 failed to initialize"）。CamScanner等の**写真スキャンは JPEG(DCTDecode)** でWASM不要のため従来動いていたが、**1bit CCITT/JBIG2 のFAX圧縮スキャンで発覚**。対処＝cMapと同じ方式：`vite.config.ts` の `pdfWasm`/`pdfWasmDev` で `node_modules/pdfjs-dist/wasm` を **dist/wasm** へコピー＆開発時 `/wasm/`（.wasmは`application/wasm`）で配信し、`extract.ts` が `wasmUrl = import.meta.env.BASE_URL + 'wasm/'` を全 `getDocument`（`PDF_OPTS`）に渡す。wasm(jbig2/openjpeg/qcms 約1.5MB) はリポジトリに含めずビルド時コピー。検証は `scratchpad` の repro（`@napi-rs/canvas`＋pdfjsで wasmUrl 有無を比較＝黒画素0%→1.62%で文字が出る）。
- **楽天明細パースの「行崩れ」対策（実害あり・対処済み）**: `extractPdfRows` は同じY座標(±3px)の断片を1行に束ねるが、ごく稀に1明細のセルが複数Yに分かれ、支払方法「1回払い」のうち**「払い」だけ別行に落ち「1回」が明細行に残る**ことがある（実例: 2026-06 の `APPLE COM BILL ¥1,645`）。旧実装は「払い」で分割して金額を拾っていたため、払いが無い行では**回数の「1」を金額に拾い ¥1 になる**（→6ヶ月合計が¥1,644過少、娯楽・サブスクだけズレる症状）。対処として `parse.ts` は**支払方法の「N回」を `/[0-9０-９]+\s*回/` で除去してから**先頭の金額を拾う（「払い」分割に依存しない）。6請求月すべてが請求額と一致することを `scratchpad` の replicate スクリプトで検証済み。
- **Azure F0 は月500ページ無料**。OCRは1取込=1ページ。個人利用なら十分。自動保存せず必ずレビュー（OCRは桁誤読がありうる）。
- **スキャン画像は Azure F0 の「1ファイル4MB上限」に注意（実害あり・対処済み）**: `extract.ts` の `renderPdfFirstPage` は OCR送信用画像を **JPEG** で出力し、4MB未満になるよう品質を自動調整する。**PNGで出すと CamScanner 等の高解像度写真PDFが4MBを超え、Azureが受信拒否→Edge Functionが非2xx→「OCRに失敗しました：Edge Function returned a non-2xx status code」**になる（プリンタ等の低ノイズPNGは4MB未満で通るため“特定のPDFだけ失敗”に見える）。元PDFが高解像度な場合は目標幅(約2200px)へ**縮小**もする（`scale=Math.min(3, targetWidth/base.width)`。`Math.max(1,…)`で下限1にすると縮小されず肥大化するので入れない）。
- **OCRエラーは実際の理由を表示する**: supabase-js の `functions.invoke` は非2xxだと汎用文言しか返さないため、`ocr.ts` は `error.context`(Response)のボディ`{error, detail}`を読んで Azure の実HTTPコード等を表示する。原因切り分け（4MB超=413/InvalidContentLength、キー失効=401、枠超過=429 など）はここを見る。
- **`.env` はリポジトリに含めない**（.gitignore 済み）。Supabase の URL と publishable key は `src/lib/supabase.ts` にフォールバックでハードコード済み。publishable key は公開前提で、データは RLS で保護。
- **PWA**: Service Worker は `vite-plugin-pwa`（autoUpdate）が生成。**アプリシェル＋取込チャンク（pdf.js本体 `extract-*.js`・ワーカー含む）をまとめて事前キャッシュ**する（`vite.config.ts` の workbox）。新バージョンは再読み込みで反映。
- **PWAの落とし穴（実害あり・対処済み）「Importing a module script failed」**: 取込チャンク(`extract-*.js`)を事前キャッシュから外す（旧 `globIgnores: ['**/extract-*.js']`）と、再デプロイでチャンクのハッシュが変わった際に、**古いアプリ殻（SWキャッシュ）が、サーバーから削除済みの旧 `extract-*.js` を動的import しようとして失敗**する（バージョン不整合）。→ **取込チャンクも `globPatterns` で事前キャッシュに含める**ことで、SWのバージョンと常に一致させて防ぐ（`navigateFallbackDenylist: [/\/assets\//]` で資産にindex.htmlを返さないのも併用、`maximumFileSizeToCacheInBytes` をワーカーサイズに合わせて拡大）。古い端末でキャッシュが残ってこのエラーが出る場合は、**プライベートタブで開く / Safari「設定→Safari→詳細→Webサイトデータ」で `github.io` を削除**して更新する。
- **レイアウトはアプリシェル構造（実害あり・対処済み）**: `.app` を画面高（`100dvh`）で固定しスクロールさせず（`display:flex; flex-direction:column; overflow:hidden`）、スクロールするのは `.content` の内側だけ（`flex:1; overflow-y:auto; overscroll-behavior-y:contain`）。こうしないと iOS のページ全体スクロール（ゴムバンド／ツールバー連動）で**固定タブバー/FABが一緒に動いて見える**（オーナー報告で対処）。モーダルの背景固定は body の overflow ではなく **`body.modal-open .content{overflow:hidden}`**（スクロール領域が `.content` のため。ShiftCalendar が付与）。**重要：`.content` はiOSで独自の重なり順（stacking context）を作るため、その中で開くモーダルは固定タブバー/FABの下に潜って見えなくなる（実害あり・対処済み＝給与取込が下部に潜って見えない）。対策＝全モーダルの `.modal-backdrop` に `use:portal`（`src/lib/portal.ts`）を付け、body直下へ出して常に最前面にする**（新しいモーダルを追加したら必ず `use:portal` を付ける）。**上部バー（`.topbar`：yutori／サインアウト）は撤去**し、`.content` に `padding-top: env(safe-area-inset-top)` でノッチを回避。**サインアウトは設定タブ最下部の `.signout` ボタンに移動**。
- **デザインは iOS調（案A）＋ Liquid Glass 風**（オーナー承認済み・段階導入中）。背景は iOS グレー（`--bg`）、カードは枠線なし＋淡い影の「グループド」。**タブバーと入力(FAB)ボタンは浮遊するガラス**（`backdrop-filter: blur+saturate` ＋ `--glass-bg/--glass-edge/--glass-hi/--glass-cap`、`.tabbar`/`.tab.active::before`/`.fab`）。タブのアイコンは絵文字をやめ **App.svelte の `tabIcon` スニペット（Lucide風インラインSVG）**。Webでは本物の屈折は出ない（近似）。**第1段＝シェル（背景/カード/タブ/FAB）まで適用済み、各画面の中身は順次グループド化していく予定**。
- **ビルド時の a11y 警告**（モーダル背景やli等）は出るがビルド成功・動作に影響なし。
- **定期の重複計上防止はヒューリスティック**（同一カテゴリ・金額・日付・source='recurring'）。厳密にするなら transactions に recurring_rule_id 列を足す（スキーマ変更）。
- **GitHub Pages の base path** は `/budget-tracker/`（vite.config.ts の `repo`）。リポジトリ名を変えたらここも変更。
- **Supabase無料枠の自動停止（実害あり・対処済み）**: 約7日間アクセスが無いとプロジェクトが**一時停止（paused）**する。停止中は全通信が失敗し、アプリは**サインインで「Load failed」＋勝手にログアウト＋「読み込み中」で固まったように見える**（パスワードやコードの問題ではない。**データは安全に保持される**）。**復旧**＝Supabaseダッシュボードで **Resume project**（無料。数分でActive。`Upgrade to Pro`は有料なので押さない）→アプリ再読込→従来のメール/パスワードでサインイン。**再発防止**＝`.github/workflows/keepalive.yml` が毎日Supabase REST（`/rest/v1/settings?select=user_id`）へクエリして「使用中」を保つ（**定期実行は既定ブランチmainでのみ**なので、この対策はmainにマージして初めて効く）。停止済みプロジェクトをpingで復活はできない（Resumeは手動）。**落とし穴（実害あり・対処済み）**：pingは必ず**2xxを返す本物のクエリ**にすること。旧実装は `select=id` で **HTTP 400（column settings.id does not exist／主キーは`user_id`で`id`列は無い）** になっており、ワークフローは「000以外＝成功」で緑に見えていたが実際はエラー応答で、**アクティビティとしてカウントされず停止を防げていなかった**（2026-08に再停止して発覚）。対処＝クエリを `select=user_id` に修正し、**2xx以外は失敗扱いにして通知が飛ぶ**ようにした（壊れても気づける）。それでも無料枠は停止しうるため、確実に止めたくない場合は **Supabase Pro（有料）** が確実。**エラー表示**＝`Auth.svelte` の `friendly()` が「Load failed/Failed to fetch」等を『サーバーに接続できませんでした…（データベースが一時停止している可能性があります）』の日本語に変換し、原因を分かりやすくした（`Invalid login credentials`＝「メール/パスワードが違います」等も変換。メールは `.trim()`＋`autocapitalize=none` でモバイルの空白/大文字化も予防）。

---

## 9. ローカル開発

```bash
npm install
cp .env.example .env     # 任意。URL/keyを入れる（無くてもフォールバックで動く）
npm run dev              # http://localhost:5173
npm run dev -- --host    # 同一Wi-FiのiPhoneからも開ける
npm run check            # 型チェック（svelte-check + tsc）
npm test                 # 単体テスト（vitest。src/**/*.test.ts）
npm run build            # 本番ビルド確認
```

---

## 10. デプロイ手順（iPhoneだけで完結）

このプロジェクトは **Claude Code on the web（クラウド実行）** で更新する運用。PCは不要。

1. Claude（アプリ/web）の Code で budget-tracker リポジトリにタスクを投げる
2. Claude Code がブランチを push して **PR を作成**（CLAUDE.md の更新も同じPRに含める＝§運用ルール）
3. GitHub（iPhoneでも可）で **PR を `main` にマージ**
4. `main` への push で `.github/workflows/deploy.yml` が走り、GitHub Pages へ自動デプロイ
5. `https://lorecajp.github.io/budget-tracker/` を再読み込み（PWAインストール済みなら自動更新）

※ Settings → Pages → Source は「GitHub Actions」。デプロイは **`main` への push でのみ** 発火。

---

## 11. 次にやると良いこと（推奨順）

> **現在は §12「作り替え」を最優先で進めている。** 以下は作り替え前からの残作業（作り替えで不要になるものもある）。

1. CSV取込（使っているカード/銀行から順に。レビュー画面は PayslipImport を参考に）
2. ~~データの JSON エクスポート~~（実装済み。設定→データ→書き出す＝`exportAllData`）
3. 定期の週次対応
4. 完全オフライン入力＋同期（PWA フェーズ2・大きめ）
5. 汎用レシートOCR

実装は必ず §4 の規約に従い、データ操作は `src/lib/db.ts` に集約。**そして変更したら CLAUDE.md も同じPRで更新する（冒頭の運用ルール）。**

---

## 12. 作り替え（進行中・2026-11〜）

オーナーと相談して決めた方針（2026-11-09）。**今の画面は残したまま、同じアプリの中に新しい画面を作り、できたら切り替える**（給与取込・扶養・楽天取込・ログイン/世帯共有・Safari対策などの土台は作り直さず使う）。

- 試作（操作できる。オーナーのみ閲覧）：https://claude.ai/artifact/1AivyZHk9cHB2x47SAa9me （実データ 2026-11-09 書き出しで作成。見た目・計算の手本）
- 2026-10-01 に作った「月×費目の予定と実績」の案（PR #80・`claude/redesign-month-entries`・`month_entries` 表）は、下の「割り当て」の考え方と形が違うため**採用しない**（PR は閉じた。ブランチは参考に残す）。

### 目的（オーナーの言葉）
**今月・来月・先々の支払いが、いつ・いくらあるのかを知り、それに備える準備をしたい。**
- 大きな支払い：どんな項目が・いつ（何月何日／何月の給料で払うか）・いくらあり、**項目ごとにいくら積み立てられていて、あといくら足りないか**。
- 毎月の支出：どんな項目が・いつ・いくらあり、**項目ごとにお金を用意できているか**。

### 決まった考え方
| 項目 | 決まったこと |
|---|---|
| 用意の考え方 | 口座の残高ではなく、**その月の「使えるお金」から項目ごとに割り当てる**（割り当てた額＝用意できた額） |
| 使えるお金 | その月の収入（給与明細の取込で確定）＋前の月の繰り越し＋**指定した口座（貯金＝住信SBI）から使う額**（手入力） |
| 二重に数えない | 給料を受け取る口座（楽天銀行）は「口座から使う」に選べない（給料と二重になるため）。受取口座の残りは繰り越しとして数える |
| 区切り | **25日の給料で、25日〜翌24日に落ちる支払いを払う**（今の予算月と同じ。`settings.month_start_day`）。えみの給料（30日・31日・翌1日）も同じ区切りの収入 |
| 余り | 割り当てなかったお金は「まだ割り当てていないお金」として見せ、次の月へ繰り越す |
| 予定と実際の差 | **自動では動かさない**。差額（例：¥8,400 不足）を見せ、オーナーが割り当てを手で直して後から合わせる |
| 大きな支払い | 毎月の積立額＝（金額 − 積立済み）÷ 払う月までの回数 を自動で出す（手で変えられる。空欄で自動に戻る）。貯金から項目へ割り当ても可。項目ごとに「積立済み／あと」を出す。備えは住信SBIへ移す |
| 口座 | 項目ごとに引き落とし口座を持ち、割り当てを口座ごとに足して「給料が入ったら移す額（楽天銀行（ゆうき）→ ゆうちょ・住信SBI）」を出す |
| 振り返り | 全部の月を見られる（制限なし）。**年ごとに切り替え**て、月ごとの入った額・出た額・差し引きを一覧 |

### 決まった画面（試作どおり）
- タブは **今月 ／ 大きな支払い ／ 扶養 ／ その他** の4つ。
  - 今月：‹ › で月を移動（左上「‹ 2026年」で年の画面へ）。まだ割り当てていないお金・使えるお金（収入・繰り越し・貯金から）・毎月の支出（日付・口座・必要な額・用意済み/あと/不足）・大きな支払いの積立・この月に払う大きな支払い・給料が入ったら移す額。「残りN件を割り当てる」で一括割り当て。
  - 大きな支払い：払う日の順に、金額・何月の給料で払うか・積立済み/あと・毎月の積立×残り回数。
  - 扶養：今のまま。ただし「あと働ける時間」は**金額の残りと週20時間（月約86時間）の少ない方**を出す（2026年10月から週20時間以上で社保加入のため）。
  - その他：明細を取り込む（給与とカードを PDF で自動判別・入口は1つ）／毎月の支出／大きな支払い／口座／カードのふりかえり（今の楽天分析）／設定。
- 見た目：**iPhone 純正アプリの作法**（端末の文字＝ヒラギノ、灰色の背景に白い一覧、左を空けた細い区切り線、影なし、状態は色付きの小さな文字だけ）。操作の色は**セージ**（文字 `#4F6B3A`・塗り `#5E7A45`・棒 `#7E9466`）。

### 画面の設計の決定版（2026-12-27 オーナー了承。⑥はこの形で作る）
**上の「決まった画面（試作どおり）」の見た目・タブより、こちらを優先する。** 作る順番：**ホーム ✅ → 特別費 ✅ → 明細を読み込む・カード ✅ → 扶養 ✅ → 口座・税金・設定 ✅ → 古い画面を消す（まだ）**（作ったところは下の「新しいホーム」「新しいほかのページ」）。
- 試作（操作できる。オーナーのみ閲覧）：全ページの決定版 https://claude.ai/artifact/ULUg8HAM5u5QUXdZGFRq2b 。数字は一部見本。
- タブ：**ホーム ／ 特別費 ／ カード ／ 扶養 ／ その他**。えみのログインは**扶養と「その他」（設定だけ）**を見せ、収入・カード・口座・税金は見せない（RLS をどうするかは実装の時に検討）。
- 共通：
  - iPhone 標準風（白とグレー）。支払いごとに**色つきアイコン**。一覧とアイコン表示を切り替えられる。金額には必ず「円」。数字の右端と「円」の位置をそろえる。間隔は 8 の倍数。
  - **円グラフ**：円の左右にアイコン＋金額を縦2列（片側6個まで。7個以上は大きい5個＋「ほか」）。項目が何個でも、ページ・月・カードの絞り込みを変えても**円の位置と大きさは変えない**。押すと中央に名前と金額。
  - 出さないもの：灰色の説明文、催促する赤字、フォーカスの枠、三本線、強い色で塗る画面。開いた画面の後ろは動かさない。
  - 支払いは**長押し**で動かし、下のメニューが「給料（緑）・貯金（青）・賞与（橙）・臨時収入（桃）」の枠に変わって入れられる。入れた先の色でアイコンを囲む（未定は点線）。
- ホーム：月名は「2026年12月度」。種類ごと（固定費→変動費→特別費、毎月同じ並び）／口座ごと。口座ごとは口座でまとめた円＋右に口座名と金額。下に給料・貯金・賞与・臨時収入の残り。
- 特別費：先の月まで月ごとに並べる。
- カード：すべて／楽天／JCB。使いみちのアイコンの場所は固定（使っていない所は空ける）。未確定は「約」（→ 予想をやめたので「〜」と「まだ」。下の「新しいほかのページ」）。分割・リボは先の月に上乗せ。JCB は15日締め・翌月10日払いで楽天銀行（ゆうき）から引き落とし（明細は CSV で読む）。
- 扶養：
  - 上のカード：信号と一言、「今年あと」「月あたり」の時間と金額、カードと同じ高さのバー（いまの金額＝支給済み＋見込み・交通費除く／123万円まで○%）。
  - **上限は 123万円**（会社の扶養手当の条件。2026年に103万円から変更。交通費を含むかは会社に確認中）。あと働ける量は「123万円まで」と「**月82時間**（週約19時間）」の少ない方。
  - 「内訳」は上のカードの中に折りたたむ：支給済み／見込み／合計（それぞれ給料と交通費に分かれる）、勤務の表（○月〜○月支給分・見込みは最大2か月分・合計・月平均）、上限（123万円は交通費除く・130万円は交通費込み）、月ごとの表。
  - 月の一覧は**シフトの月**で並べる：前年12月→1月→…→11月が「○年分」、最後の12月は「翌年分」に分ける（給料は翌月末支給のため）。まだ先の月は折りたたむ。
  - 月を押すと：給料の額、シフト合計・給料・交通費、シフトのカレンダー（月曜始まり・土日は細く・前後の月の日も見せる・右端に週の合計。20時間以上の週は黄色）。日付を押すと、今までに使った時間帯が多い順に全部出る＋時刻の入力＋削除。
  - 給料の額は、明細があれば明細、手入力があれば手入力、無ければシフトからの見込み（灰色）。
- その他（この並び）：**明細を読み込む ／ 口座 ／ 税金 ／ 設定 ／ 箱で見る**。
  - 明細を読み込む：入口は「PDFを選ぶ」1つ。給料（2人分）・楽天・JCB を自動で見分け、確かめてから登録。種類ごとに、いつの分まで入っているかを出す。
  - 口座：全部の口座の**残高（手で入れる）**と、**給料から移す額**（楽天ゆうき以外の口座ごと）。口座を押すと、その月にその口座から出る支払いの一覧。**住信SBI の残高が「貯金」の枠の元の額**になる（ほかの口座の残高は見るだけ）。
  - 設定：月の始まり、えみの時給、扶養の1年の上限（123万円）と1か月の上限（82時間）、データの書き出し、サインアウト。
- 税金（「その他」の中）：
  - 出すもの：年末調整で戻る／払う額（ゆうき・えみ）、ふるさと納税の上限（ゆうき。「いま寄付できる額」は**いつも低めで計算**）、内訳、住民税（毎月の額。6月に変わる）。
  - 収入は、毎月の給料・1月と7月の**営業歩合**・3月と9月のボーナスを分けて、**低め／いつも通り／高め**の3つで持つ。歩合は「**なし**」を選べる。実際の額が入ったら確定としてそれを使う。
  - つなぎ方：戻る額は**低めの額**を12月度のホームの「臨時収入」へ。不足なら12月度の特別費へ。ふるさと納税も低めの額で特別費へ（支払いは12月31日まで）。住民税の変化は6月からの給料の残りに入れる。
  - 計算：年末調整＝引かれた所得税 − 1年分の所得税。毎月の所得税は「その月の額が1年続く」とみなすので歩合の月は多めに引かれ、ボーナスは前の月の給料で率が決まるので少なめになる。控除は社会保険料・配偶者控除・生命保険料控除（iDeCo・住宅ローンは無し）。基礎控除は2026・2027年だけ、合計所得489万円以下で104万円（本則62万円＋特例42万円）。**2028年からは変わるので、年ごとに税の決まりを直せる作りにする**。
  - 2026年分の年末調整の結果（12月の明細）で、計算が合っているかを確かめる（オーナーが後で用意）。
- 決まりを作った時に調べたこと（2026・2027年の収入）：本人の所得税は178万円まで0円、配偶者控除は136万円まで。住民税がかからない上限は市によって 112万〜119万円（住んでいる市の案内で確かめる）。社会保険は2026年10月から金額ではなく週20時間以上で加入。

### 新しいホーム（2026-12-27 実装。決定版の1つ目）
ホームは `src/components/plan/HomeMonth.svelte`（②の `PlanMonth.svelte` は**もう表示していない**。口座の役割・年ごとの画面などの参考に残してあり、最後の片付けで消す）。
- 計算は `src/lib/plan/home.ts`（純粋関数。テスト `home.test.ts`）、アイコンは `icons.ts`（Lucide）＋`PlanIcon.svelte`、保存は `db.ts` の「新しいホーム」の節。
- 入れ物は **`supabase/home.sql`**（plan.sql の後に実行。列の追加と `plan_pots` だけで、既存データは変えない）。**本番DBに適用済み（2026-12-27。既存データは変わらず）**。
  - `plan_lines.source`＝その月のその項目を何で払うか（salary/savings/bonus/extra/none。空は、毎月の項目＝2026年12月度までは給料・**2027年1月度から先は未定**（`UNSORTED_FROM`。オーナーが自分で振り分けるため）、特別費＝未定）。特別費は払う月の `kind='big'` の行に入れる。
  - `scheduled_payments` に `item_group`（固定費/変動費。空ならカテゴリの区分。おこづかい・カードは変動費）・`icon`・`icon_color`・`pay_method`・`start_month`・`end_month`。`special_expenses` に `icon`・`icon_color`・`pay_method`。
- 枠の額：
  - 給料＝明細の手取り。明細がまだの人は**直近6回の手取りの真ん中**（歩合の月に引っぱられないため）。手で入れた額（`plan_pots`）が一番優先。
  - 賞与＝**入る月（3月度と9月度）だけの枠**。明細が無ければ前回の額。ほかの月には枠を出さない（2026-12-27 オーナーの決定。余りは住信SBIに移すので「貯金」になる）。給料・臨時収入も繰り越さない＝**次の月へ残るのは貯金だけ**。
  - **取り置き**（2026-12-27 に「貯金」から名前を変えた。先の支払いのために住信SBIに置いておくお金で、本来の貯金ではないため。この文書のほかの所の「貯金の枠」も同じもの。コードでは `savings`）＝`accounts.role='savings'` の口座の残高 − 残高を入れた日より後に貯金で払うもの。ホームの「取り置き」を押すと口座と残高を入れられる。
  - 臨時収入＝その月に手で入れた額。
- 毎月の額は、直すと**その月だけ**（`plan_lines.planned`）。「この金額を先の月にも使う」で決まりの額を変える（`changeRuleAmountFrom`。前の月には今までの額を書いておくので、過去の額は変わらない）。消すのも「○月度から先」で、前の月には残る。
- 特別費のくりかえし（毎年・2年ごと）は、**先の年の分をDBに作らずに計算で出す**（`occurrences`）。直した時だけ、その年の行を作る。同じ名前の次の行がある年からは、その行に引き継ぐ。
- 日にち未定の特別費は、その月の1日として扱う（12月中 → 11月度）。
- **落とし穴**：db.ts の取得は失敗すると空を返すので、通信できない時に「0円」と見せないよう `loadHomeInput` で1回だけ確かめてエラーにしている。

### 手元のお金と支払い（2026-12-27 実装。オーナーの希望）
全部のお金から、これからの大きな支払いを引いて「あまる／足りない」を出す。ホーム（今の月度）の枠の下から開く。画面は `Cover.svelte`、計算は `src/lib/plan/cover.ts`（純粋関数＋テスト）。DBの形は変えていない。
- お金＝**給料が入る口座（ゆうき楽天）・取り置き・現金**の残高＋これから入る今の月度の給料。**えみの給料は、おこづかい（えみ楽天から出る毎月の支払い）を引いた額が、ゆうき楽天に振り込まれる**（オーナーに確認済み）。予定でも**最初から手元のお金に数える**。額は「手元のお金」で手で入れられる（えみ楽天の `balance` に入れ、その月度の間だけ使う。空なら前の給料からの見込み）。入る日が過ぎたら、ゆうき楽天の残高に足して出す。
- 残高は**今日の額にして出す**：入れた日のあとの給料と引き落としを足し引きする（保存はしない）。過ぎた支払いは並べない。残高を入れ直すと、それまでの出入りは入っているとみなす。
- 「お金を移す」：移す元は今日の額から引いて今日の残高として保存、移す先は残高が入っていれば足す。金額の初めの値は、その口座から出る今の月度の毎月の支払い（`moveGuess`）。
- ゆうちょ・えみ楽天（使い方が「支払い」の口座）は、もう分けてあるお金なので、残高もそこから出る毎月の支払いも出さない（2026-12-27 オーナーの決定）。
- 支払い＝明日から先。選んだ「いつまで」の月度まで。**先の月度はカードと特別費だけ**（毎月の支払いは、その月の給料で払うため）。その給料の残りは、印を付けた時だけ足す。決まっていないカードは0円で「まだ」。口座を決めていない特別費は、日が過ぎても払ったと入れるまで残す。
- 見た目は**日にち順**：支払いのたびに、残りがいくらになるかを並べる（`stepsOf`）。一番上の行は「手元のお金」の合計（押すと残高を直す画面）。「いま」などの見出しは置かない（オーナーの希望）。行を押すと、数える／数えないが変わる（外した行も残す）。決まっていない支払い（0円）は出さない。残高・移すは、ボタンの先の別の画面。3つの案（2本の柱・日にち順・短い表）のうち、柱を一度作った後に、オーナーが日にち順を選んだ。
- 支払いを足す入口は置かない（特別費と同じことができる入口が2つになるため）。
- 何で払うか（枠）とは別の計算。印と「いつまで」は端末ごとに localStorage（`coverpref.svelte.ts`）。
- 落とし穴：hm.css に同じ名前のクラス（`hm-pick`）があり、並びが崩れた。新しいクラスは先に hm.css を検索してから付ける。

### 新しいほかのページ（2026-12-27 実装。新しい画面が標準になった）
- **新しい画面が標準**（`localStorage.yutori_new_ui` が `'0'` の時だけ古い画面）。「その他」→「設定」→「古い画面に戻す」で戻り、古い設定の「新しい画面を使う」で新しい方へ。**古い画面は1〜2週間使って困らなければ消す**（消すのは画面だけ。データは残す）。
- タブ：ホーム／特別費／カード／扶養／その他。えみは扶養と「その他」（＝設定だけ。書き出し・古い画面は出さない）。**画面で隠しているだけで、RLS では世帯のデータを読める**。
- 入れ物は `supabase/pages.sql`（本番DBに適用済み 2026-12-27。列・表の追加と `card_source` の決まりに 'jcb' を足しただけで、行は変えていない）。未適用でも画面は動く（保存だけできない）。
- 特別費：これから1年（くりかえしの先の年も計算で出す）。下の「過ぎた分」から前の年の項目を開いて「毎年」にすると、次の年の分が出る。
- **毎月取り置く額**（2026-12-27 オーナーの希望）：特別費のページの枠の下（`asideOf`）。これから2年の特別費をお金が出る日の順に足し、**どの支払いの時も足りる一番小さい毎月の額**を出す（1,000円の位に切り上げ。取り置くのは給料日）。単純にならした額だけだと、近い大きな支払い（車検など）に間に合わないため。
  - 取り置きの残高が入っていれば、その残りを先に使う。入っていない時は項目の「取ってある額」を引く。何で払うか決めたものと、税金のページから出る項目（ふるさと納税など）は入れない。
- **毎月の積立**（2026-12-27 オーナーの希望。ディズニー貯金）：特別費の「毎月の積立」（`special_expenses.monthly_amount`）に額を入れると、払う月度の前の月度まで、ホームに「○○貯金」の行が給料日に出る（`savePlans`。最初から給料で払う）。DBの形は変えていない。
  - その月だけの額は、積み立てる月度の `plan_lines`（kind='big'）の `planned`。ほかに足した額は `saved_opening`。貯まった額は保存せず計算する。くりかえしの次の回は、前の回を払った次の月度から。
  - お金は取り置きの口座に移すだけなので、手元のお金の支払いには数えない。「毎月取り置く額」にも入れず、取り置きの残高からも除く。
- **使わない貯金**：毎月の支払いに「貯金（使わない）」として入れる（名前に「貯金」「食費」「日用品」「交際費」とある毎月の支払いは、2027年1月度から先も最初から給料＝`ALWAYS_SALARY`。食費・日用品代・交際費は現金で払う 2026-12-28）。移す先の口座は、オーナーが後で伝える。
- **カードで払う特別費**（2026-12-27 オーナーの希望）：特別費の「払い方」で楽天カード／JCBカードを選ぶと、額は**カードの請求の方で1回だけ**数える（`special_expenses.pay_method` にカードの名前を入れる。DBの形は変えていない）。
  - 払う日と締め日から引き落としの月を出し（`viaOf`）、明細がまだの月は「分かっている額」に足す（`chargesOn`）。明細か決まった請求額が入ったら足さない。「今日までに使った額」を入れた日までに払ったものも足さない。
  - ホーム・手元のお金・枠は `homeItems`（カードで払う特別費は入らない）、特別費のページは `specialItems`（全部出す。このページの合計には入れる）。
  - 毎月の支払いにそのカードの行が無い月は、足す先が無いので特別費のまま数える。何で払うか・どこからは、カードの行の方で決める。
  - カードを変える時は、項目を開いて選び直すだけ。先の年の分で変えると、その年から先が変わる。
- **サブスク**（2026-12-27 オーナーの希望）：カードのページの「サブスク」から一覧を開く（`Subs.svelte`、計算は home.ts の `subList`・`subDates`）。
  - 毎月のものは `scheduled_payments` の行で、**`pay_method` がカードの名前のもの**（DBの形は変えていない）。ホームの合計には入れず（`homeItems` が飛ばす）、特別費と同じく、明細がまだの月のカードの請求に足す。明細が入ったら足さない。
  - `start_month`・`end_month` は、サブスクでは月度ではなく**払う日の月**（`end_month` の月からは払わない）。画面の「最後の月」はその1つ前。
  - **周期**：毎月のほかに「○か月ごと」（`every_months`）・「○日ごと」（`every_days`）。`due_date`（払う日のうちの1回）から先の日を計算で出す。入れ物は **`supabase/subs.sql`**（本番DBに適用済み 2026-12-27。列を足すだけ。無くても毎月の分は動く）。「毎月」の合計は、ならした額で足す（`perMonth`）。
  - 毎年・2年ごとのものは、カードで払う特別費から次の1回を出す（2回入れなくてよいように）。直すのは特別費のページ。「毎月の積立」のあるもの（ディズニー）は、サブスクではないので出さない。
  - **ホームにも見せる**（2026-12-27 オーナーの希望）：「種類ごと」で、変動費 → サブスク（毎月。`subItems`）→ 特別費・サブスク（年払い）（`specialItems`）の順。払う日の月度に出す。カードで払うもの（`via` があるもの）は、カードの請求の中で数えるので、**円グラフ・月の合計・枠には入れない**。押すとその項目を直せる。口座ごと・箱では出さない。
- **減らしたい店**（2026-12-27 オーナーの希望。DMM は0円、スタバは月3,000円が目安）：カードのページから開く（`Watch.svelte`、計算は `watch.ts`＋テスト）。カードの明細を**買った月**で数え、明細がある一番新しい月まで出す。店の名前は `flatShop` で書き方をそろえて見分ける。店と目安は端末ごとに localStorage（`yutori_watch`）。
  - コンビニは**楽天銀行のデビットカード**で払っている（カードの明細に出ない）ので、入れていない。
- カード：`cardView`（home.ts）が、請求額＝その月の実際の額 → 明細の合計 → 手入力の請求額（`card_months.billed`）→ 自分で入れた目安 → 今日までに使った額＋分割・リボ・スキップ払い の順で決める。**買い物の予想（平均）は入れない**（2026-12-27 オーナーの希望）。いま分かっている分だけの額は「11,216円〜」、何も分からなければ「まだ」、自分で入れた目安は「約」（`amtText`）。円は、選んだカード全部の明細がある月だけ使いみち（場所固定）、無ければカードごと。ホームにカードの行が無ければ「ホームの毎月の支払いに足す」が出る（自動では足さない）。額は0で足す。本番には楽天・JCB とも足してある（2026年12月度から。2026-12-27）。
  - カードの引き落としは月度で数える：楽天27日＝同じ月、JCB10日＝次の月（`billMonth`）。
- 明細を読み込む：`statement.ts` が見分ける。文字の無いPDF（スキャン）は給与明細とみなして OCR。**給与も楽天も、新しい分を入れてから前の分を消す**（途中で失敗しても無くならない）。
  - **カードは CSV を読める**（`src/lib/cardcsv.ts`。オーナーは楽天 e-NAVI と MyJCB から CSV を出す。楽天は UTF-8・JCB は Shift_JIS）。本物のCSVで、JCB は明細に書いてある請求額と合計が一致、楽天は「当月請求額」の列の合計と一致。額は「その月に請求される額」（分割は今回の分・手数料こみ）。3回以上の分割とリボは使いみち「分割・リボ」。名前・カード番号は取り出さない。JCB の PDF は読めない（CSV を選ぶよう出す）。
  - JCB も `rakuten_transactions` に入れ、`card`（'rakuten'/'jcb'）で分ける。入れ物は **`supabase/cards_jcb.sql`（本番DBに適用済み 2026-12-27）**。`listCardTx`＝両方、`listRakutenTx`（古い画面）＝楽天だけ。
  - 2026年1月〜2027年1月の本物のCSV 28個を画面で2回ずつ読み込ませて確認済み（JCB 13個は、書いてある請求額と全部一致）。
    - 楽天の額は「N月支払金額」の列（空なら支払総額）。「当月請求額」の列は、古いCSVには無く、先に払い終えた月は0になる（2026年9月分。オーナー確認済み）ので使わない（合わない時に画面で知らせるだけ）。
    - **楽天カードは2枚ある**（ファイル名の下4桁が違う）。同じ月に両方入るよう、入れ替えで消すのは今回の明細と同じ行（日付・額・店の頭3文字＝`sameRows`）だけ。前にあって今回無い行は残る。
    - JCB の「Ｓ１・支払方法変更」はスキップ払い。その月の額には入れず、払う月ごとに手数料こみで `card_installments` に入れる（`later`→`saveLater`）。払いが空欄で、取り消しでもスキップ払いでもない行は、**引き落としの前に払い終えた買い物**（オーナー確認済み）＝`prepaid` としてその月に入れる。
    - 店名は `flat` で書き方をそろえてから見分ける（楽天は半角ｶﾅ、JCB は全角）。
  - 楽天のPDFで、利用者が「ETC」の行（高速代）を読み飛ばしていたので直した。PDFで読み込んだ2月・4月に抜けていた高速代は、本番に足した。
  - **本番に登録済み（2026-12-27）**：カードは2枚の楽天と JCB の 2026年1月〜2027年1月の請求が全部。えみの給料は2026年1〜11月に入った分が全部（明細の本年累計と一致）。スキップ払いと分割の残りは `card_installments`。ゆうきの給料と賞与も2026年分が全部（年収・社会保険料・所得税の合計が源泉徴収票と一致。明細が無かった4月分は、源泉徴収票と入金額から逆算）。
  - テイクミーは鬼酔（定食屋）の支払いで付く名前＝食・カフェ。
  - 本物の明細（PDF・CSV）や中の額・名前は、リポジトリに入れない（テストは作り物の数字）。
- 扶養：最初に開くのは「今月のシフトの給料が入る年」（12月は翌年）。月初1〜5日の支給は前の月末分とみなす（`payKeyOf`）。額は 明細 ＞ 手入力 ＞ シフト。交通費の見込みは1日360円（`COMMUTE_PER_DAY`）。
- 税金：明細がある月は明細の額、無い月は見込み。見込みの初期値は前の明細から計算する（歩合の低めは0円）ので、家計の額をコードに書かない。低めの戻る額→12月度の臨時収入、ふるさと納税・不足→特別費（`tax_key` の行。`budget_amount` が0の間は計算した額、`actual_amount`=0 は消した印）、住民税の変化→給料の見込み。12月の明細を読み込むと、戻った額（カテゴリの無い収入）を12月度の臨時収入に**確定**として出す。
  - **2026年分は源泉徴収票と1円まで一致**（年収・社会保険料・税額・還付額。2026-12-27 確認）。そのために合わせたこと：年収は660万円まで4,000円の倍数に切り下げて給与所得控除を出す／税額は100円未満切り捨て／`payslip_details.commute` は**通勤費＋営業交通費**（＝総支給 − 税法上支給額。営業交通費も税金がかからない）／住民税の生命保険料控除は所得税の7割。
  - 給与明細のOCRは「年調還付額」「年調不足額」も読む（`parseAzure.ts`＋テスト。本物の画像での確認はまだ）。
  - ふるさと納税は12月20日の支払いとして出し、過ぎたら12月31日に出す。**2028年からの税の決まりは仮**（`RULES` に足す）。
- 口座：使い方は 給料が入る／取り置き（1つだけ）／支払い／**貯金（使わない）＝`role='keep'`**。keep は本来の貯金で、残高を見るだけ。ホームの枠・支払いの口座の選択・給料から移す額には出さない。「口座を足す」で足せる。入れ物は `supabase/keep.sql`（本番DBに適用済み 2026-12-27。CHECK に 'keep' を足すだけ）。給料が入る口座は `role='salary'`、無ければ名前に「楽天」「ゆうき」がある口座。
- 前は settings に扶養の列が無く、古い設定の時給・上限が保存されていなかった（pages.sql で解決）。
- **タブを切り替えても「読み込み中」を出さない**（オーナーの指摘で対処）：新しい画面の読み込みは必ず `src/lib/plan/load.ts` の `read.*` を使い、最初の表示は `seen.*`（`src/lib/cache.ts` が覚えている前回の内容）から出す。最新は裏で読み直して入れ替える。起動の直後に `prefetch` でほかのタブの分も読んでおく。端末には保存せず、サインアウトで消す。
- **使い勝手の決まり**（2026-12-27 の見直しで再現して直したもの。新しい画面を足す時も守る。部品は `src/lib/plan/live.ts`）：
  - 保存は `queue()` で順番に行う（前の保存の途中に入れた分を捨てていた）。保存の関数に渡す値は、先に変数に取っておく（順番が来た時にはシートが閉じていることがある）。
  - 保存する入力欄は `value=` ではなく `use:sync=` を使い、保存の後・失敗・おかしな値の後に `resync()`（画面にだけ残っていた）。
  - お知らせは `Toast.svelte`（popover）。`<dialog>` の外に普通に置くとシートの裏に隠れる。
  - 下から出る画面の後ろを動かさない：`holdBack()`（`Sheet.svelte` と HomeMonth の `<dialog>`）。`overscroll-behavior` だけだと、中身が短い時に iPhone で後ろが動いた。
  - 消すボタンは `Del.svelte`（2回押すと消える）。シートを閉じる前に `commit()`（入力の途中の分も保存する）。
  - 何で払うか・シフトは、押したらすぐ画面を変えてから保存する。
  - 時刻の入力は、両方の欄から離れた時に保存する（iPhone は回している途中でも change を出す）。
  - タブごとに、見ていた月（`place`）と位置を覚える。同じタブをもう一度押すと最初に戻る。
  - アプリに戻った時、1分以上たっていれば裏で読み直す（`live`）。日付が変わっていれば今日の画面に、新しい版が届いていれば入れ替える（シートを開いている時・入力中・`data-stay` の画面ではしない）。
- `fetchAll`（db.ts）：Supabase は1回1000行までなので、カード明細と書き出しは続きも読む。

### 実データを当てて分かったこと（2026-11-09 の書き出し）
- 口座：ゆうちょ（家賃・電気・保険・携帯・水道など）／住信SBI（定期代・**貯金**）／楽天銀行（ゆうき）（**給料の受け取り**・楽天カードの引き落とし・ゆうきおこづかい）／楽天銀行（えみ）（えみの給料・えみおこづかい）。
  - `accounts` の「ゆうき楽天」「えみ楽天」は**楽天銀行の口座**なのに種類が `credit` で登録されている（直す）。初期の「現金」「銀行」「クレジットカード」は使われていない。
- 楽天カードの請求が `scheduled_payments` ではなく `special_expenses`（特別費）に登録されていた。カードで払うものは月によってまちまち。
- 貯金（防衛費・特別費・それぞれの貯金）の残高の記録がない。特別費は「月」だけで日付がない。更新料は2年ごと（要確認）。
- 予算どおりだと**毎月の手取りより支出が多く、賞与で埋めている形**（金額は試作で確認。家計の実額はリポジトリに書かない）。

### 作る順番（PRを分ける。今の画面は最後まで残す）
| 段階 | 内容 | 終わりの目安 |
|---|---|---|
| ① データの入れ物 ✅ | Supabase に割り当ての表を足す（SQL ファイルをオーナーが実行）。案：毎月の項目は `scheduled_payments` を広げて使う（収入/支出・日付なし＝予算だけ、を持てるように）、大きな支払いは `special_expenses` を広げる（日・積立額の手入力・くりかえし＝毎年/2年ごと/1回）、**月×項目の割り当て表**（予定・実際・割り当て）と**口座から使う額の表**を新設、`accounts` に「給料の受取／割り当てに使える」の役割を足す。既存の表・データは壊さない。ロジックは純粋関数＋単体テスト | 表があり、テストが通る |
| ② 今月の画面 ✅ | 試作の「今月」を実装（設定から新しい画面に切り替えて試せるようにする） | 実データで1か月分の割り当てができる |
| ③ 大きな支払いの画面 ✅ | 試作の「大きな支払い」を実装。今の特別費の毎年の項目を引き継ぐ | 項目ごとの積立済み/あとが出る |
| ④ 取込をつなぐ ✅ | 給与明細→「使えるお金」の確定、楽天明細→カードの「実際の額」。割り当ては変えない | 明細を入れると実際の額が入る |
| ⑤ 年ごとの画面 ✅ | 全部の月の振り返りと年の切り替え | 過去の月がすべて見られる |
| ⑥ 切り替えと片付け | 新しい画面を標準にし、タブを4つに。古い画面（ホームの予実・予算・定期・支払い予定・口座配分など）を片付ける。扶養の週20時間の反映 | 古い入口が無くなる |

### 進み具合
- ① 2026-11-09：`supabase/plan.sql`（列の追加＋`plan_lines`・`fund_uses`）、計算 `src/lib/plan/allocation.ts`＋テスト、`db.ts` の読み書き（`listPlanRules` / `listBigPayments` / `listPlanLines` / `savePlanLine` / `listFundUses` / `saveFundUse` / `setAccountRole` / `setAccountBalance` / `loadPlanInput`）。**本番DBに plan.sql を適用済み（2026-11-09。既存データは変わらず）。**
- オーナーの決定（2026-11-09）：**過去の月も新しい仕組みで扱う**（使い始める月の区切りは作らない。過去の月も割り当て・実際の額を直せる）。データの直し（楽天口座の種類・特別費に入っている楽天カードの請求）は**後で**。
- ② 2026-11-09：`src/components/plan/PlanMonth.svelte`。**設定の一番上「新しい画面を試す（作り替え中）」をオン**にすると（`localStorage.yutori_new_ui='1'`・端末ごと）、ホームが新しい「今月」になる（入力ボタンは出さない）。オフで今の画面に戻る。
  - **繰り越しは割り当てを始めた月から**（`carryStartKey`＝plan_lines / fund_uses がある一番古い月。無ければ今の月）。それより前の月は繰り越し0（割り当て前の過去の月の必要額を借りとして積み上げないため。実データで −29万円の繰り越しが出たので直した）。
  - 収入の項目（`scheduled_payments.direction='in'`）は**カテゴリ（ゆうき給料など）を付けると、明細の手取りに置き換わる**。付けないと明細と二重に数える。
  - **落とし穴（実害あり・対処済み）**：`app.css` の共通クラス（`.bar` は width:70%、`.danger` は余白14px、`.neg` など）が、同じ名前の新しい画面のクラスにも効いて見た目が崩れた。新しい画面のクラスは共通クラスと重ならない名前にする（`.pbar` / `.del` / `.minus`）。
  - **落とし穴（実害あり・対処済み）**：`border: 0.5px` の区切り線は iPhone で行の位置によって描かれないことがある（オーナーのスクショで一部の線が消えていた）。新しい画面の細い線は `::before` に 1px を描いて `transform: scale(0.5)` で縮める。
  - 「新しい画面を試す」がオンのときは**タブバーも iPhone 標準の形**（`App.svelte` の `nav.tabbar.ios`。`app.css` の `.tabbar.ios`）。タブの数（6つ）は今のまま（4つへの整理は⑥）。今月の画面は `.content` の左右16pxを打ち消し、試作と同じ「画面の端から16px」にしている。
  - **設定の一番下に「バージョン」（ビルドした日時・日本時間）**を出す（`vite.config.ts` の `define: __BUILD_TIME__`）。iPhone のホーム画面のアプリは古い版が残りやすいので、反映されたかはここで確かめる。
  - 確認：実データ（書き出しJSON）を Supabase の代わりに返すモックで画面を撮って確認（割り当て・実際の額・差の表示）。スクリプトはリポジトリに入れていない（家計の実データを使うため）。
- ③ 2026-11-09：`src/components/plan/PlanBig.svelte`。新しい画面を試すとき「そなえ」タブが「大きな支払い」になる。見た目は `plan.css` に共通化（今月の画面も同じファイルを使う）。
  - **積立済みは「実際に割り当てた額＋前から貯まっていた額＋貯金から当てた額」だけ**（`trackBig`：過去の月で割り当てなかった分は0。今の月から先は見込みとして必要額を足す）。最初は割り当てなしの月も積み立てたとみなしていて、何も割り当てていないのに積立済みが出ていたので直した。
  - 毎年ある支払いは、過去の項目を開いて「次の分を作る」で来年（2年ごとなら2年後）の分を作る（自動では作らない）。
- ④ 2026-11-09：
  - 給与明細 → 使えるお金：①の `netIncomes` でつながっている（取り込んだ明細の手取りが「確定」。収入の項目にカテゴリを付けると置き換わる）。
  - 楽天カード → 実際の額：毎月の項目に `scheduled_payments.card_source='rakuten'`（今月の画面の項目の決まりで「楽天カードの明細から」に印）を付けると、**引き落とされる月（日が startDay 以上なら同じ月、未満なら次の月）の請求月の合計**（`rakuten_transactions` の statement_month ごと。`loadPlanInput` の `cardTotals`）を「実際の額」として表示する。保存はしない（計算で出す）＝明細を取り込み直すと自動で変わる。手で入れた実際の額があればそちらが優先。割り当ては変えない。行には「明細から」と出る。
  - `card_source` 列（plan.sql の 10)）→ オーナーの許可を得て 2026-11-09 に本番DBへ実行済み。
- ⑤ 2026-11-09：今月の画面の左上「‹ 2026年」で年ごとの画面（`PlanMonth.svelte` の `view='year'`）。年の切り替え（データのある一番古い年〜1年先の年）、1年の差し引き（入った/入る予定・出た/出る予定）、月ごとの一覧（タップでその月へ）。計算する範囲は「一番古いデータの年の1月〜1年先の年の12月」。
  - 出たお金＝各月の必要な額（実際の額があれば実際、無ければ予定）。**明細も割り当ても実際の額も無い過去の月は「記録なし」**とし、年の合計に入れない（決まりの額だけで数えると実際と違うため）。
- **⑥ 切り替えと片付けは 2026年11月下旬〜12月上旬のどこかで行う**（オーナーが新しい画面をしばらく使ってから。それまでは「新しい画面を試す」で並行して使う）。
- **今のデータのうち、新しい画面にまだ写していないもの**（オーナーの判断で保留。使ってみて必要になったら頼まれる。勝手に写さない）：
  1. 月ごとの予算（`budgets`）→ その月の予定の額（`plan_lines.planned`）。例：8月の家賃 ¥130,500、8・9月の携帯、6・7月の電気 ¥0
  2. 食費・日用品代・交際費（予算はあるが `scheduled_payments` に無い）→「予算だけ」の項目として追加
  3. 給料の予定（ゆうき給料・えみ給料の予算）→ 収入の項目（カテゴリ付き）
  4. 楽天カードの項目（27日・ゆうき楽天・`card_source='rakuten'`）→ 1〜7月の請求が実際の額に入る
  5. 手で入れた取引 9件（7/27・8/3）→ その月の実際の額
  - 割り当て（`allocated`）は過去の記録が無いので作らない。

- **SQL は Claude が実行できる**：クラウド環境の Network secrets に `api.supabase.com` の Supabase アクセストークン（yutori プロジェクトのみ・Database: Read-write）が保存されている。`curl -X POST https://api.supabase.com/v1/projects/hmmgvqoemblxqqivspvl/database/query -H 'Content-Type: application/json' -d '{"query":"..."}'`（認証ヘッダーはプロキシが付ける。自分で付けない）。本番DBなので、変更の前に何をするかオーナーに伝えること。

### オーナーに用意してもらうもの（並行）
- 住信SBIの貯金の今の残高（できれば項目ごと）
- ~~更新料が2年ごとかの確認~~（2年ごと。契約の書類で確認済み 2026-12-27）
