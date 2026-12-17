# GRN Construction – App User Guide

**Version:** 1.0.0  
**Prepared for:** GRN Constructions Pvt. Ltd. (Business Owners & Site Managers)  
**Document Type:** Client Handover & User Training Manual  

---

## Table of Contents

1. [Getting Started](#1-getting-started)
2. [Dashboard (Home)](#2-dashboard-home)
3. [Site Management](#3-site-management)
4. [Attendance & Daily Labour Management](#4-attendance--daily-labour-management)
5. [Weekly Labour Salary Reports](#5-weekly-labour-salary-reports)
6. [Expense Management](#6-expense-management)
7. [Material Management](#7-material-management)
8. [Site Cash Management (Accounts / Cash Book)](#8-site-cash-management-accounts--cash-book)
9. [Reports & Exports](#9-reports--exports)
10. [Notifications, Smart Search & Offline Sync](#10-notifications-smart-search--offline-sync)
11. [Profile, Account & Signing Out](#11-profile-account--signing-out)
12. [Recommended Daily Usage Workflow](#12-recommended-daily-usage-workflow)
13. [Feature Availability & Verification Notes](#13-feature-availability--verification-notes)
14. [Required Screenshots Checklist](#14-required-screenshots-checklist)

---

## 1. Getting Started

### 1.1 Installing the Application
1. Install the **GRN** mobile application on your Android or iOS device using the installation link or app store package shared by your administrator.
2. Once installed, tap the **GRN** icon on your phone's home screen to open the app.

### 1.2 How to Log In
The GRN app uses Google Sign-In for authorized team members.

1. Open the **GRN** app. You will see the **Team Portal** sign-in screen (*"Your sites. One simple place."*).
2. Tap **Continue with Google**.
3. Choose your authorized Google account from the account picker.
4. Once verified, the app automatically opens your **Home** dashboard.

> **Note:** Only authorized GRN Constructions team accounts can access company records. If you cannot sign in, contact your administrator to confirm your Google account is authorized.

### 1.3 Navigating the App
At the bottom of the screen, you will see four main tabs:
- **Home** – Your daily summary, cost overview, and active sites.
- **Sites** – View all construction sites, add new sites, and open individual site workspaces.
- **Reports** – View site-wise, material, labour, and expense reports, and export PDF or Excel (CSV) files.
- **More** – Quick access to **Labour Attendance**, **Weekly Salary**, **Materials**, **Expenses**, **Accounts** (Cash Book), **Smart Search**, and **Data Synchronization**.

> *[Screenshot Placeholder: Login Screen (`Continue with Google`) and Bottom Navigation Bar]*

---

## 2. Dashboard (Home)

The **Home** tab gives you a quick overview of all your construction projects.

### 2.1 Top Header
- **GRN Brand Logo** on the left.
- **Notifications (Bell icon)** on the top right. A small amber dot appears when you have unread alerts.
- **Profile Avatar** on the far top right. Tap it to open the **My Account** menu.

### 2.2 Period Filter & Summary Cards
1. Next to **Dashboard**, tap the period selector (default: **All Time**) to switch between **Today**, **This Week**, **This Month**, and **All Time**.
2. Below the header, four summary cards show key numbers and act as shortcuts:
   - **Labour** – Total labour cost, worker-days, and active workers today. Tap to open **Labour Attendance**.
   - **Materials** – Total material purchase cost. Tap to open **Materials**.
   - **Sites** – Number of active sites and total projects. Tap to open **Sites**.
   - **Expenses** – Total other site expenses. Tap to open **Expenses**.

### 2.3 Site-wise Overview & Active Sites
- **Site-wise Overview** shows a donut chart of costs across your top sites. Tap **View All** to open **Reports**.
- **Active Sites** lists up to 4 active projects. Tap any site card to open that site's workspace, or tap **View All** to see all active sites.
- **Pull to Refresh:** Swipe down on the dashboard to reload the latest numbers.
- **Offline Notice:** If your phone has no internet, an offline banner appears showing when data was last updated, along with a **Retry** button.

> *[Screenshot Placeholder: Home Dashboard showing Summary Cards, Donut Chart, and Active Sites]*

---

## 3. Site Management

Use the **Sites** tab to create and manage all construction projects.

### 3.1 Viewing and Filtering Sites
1. Tap the **Sites** tab at the bottom.
2. Use the **Search Site...** bar to find a site by name, location, type, or status.
3. Tap the filter button (default: **All**) to filter by **All**, **In Progress**, **Active**, **On Hold**, or **Completed**.

### 3.2 Creating a New Site
1. On the **Sites** screen, tap **Add Site** at the bottom.
2. **(Optional) Add Site Cover Photo:** Tap **Add Site Cover Photo** and choose **Take Photo** or **Choose from Gallery**.
3. Fill in the required and optional details:
   - **Site Name** *(Required)* – e.g., `Green Villa Phase 2`.
   - **Project Type** – Choose **Residential**, **Commercial**, or **Renovation**.
   - **Location** *(Required)* – Enter the site address or area.
   - **Start Date** *(Required)* – Select the start date (`DD/MM/YYYY`).
   - **Expected End** *(Optional)* – Select the expected completion date (`DD/MM/YYYY`).
   - **Project Budget (₹)** *(Required)* – Enter the total project budget.
4. Tap **Create Site** (or **Cancel** to discard).
5. **After saving:** A **Site Created** confirmation dialog appears (or **Saved Locally** if you are offline, meaning it will sync automatically when you reconnect). Tap **Done** to return.

### 3.3 Viewing, Updating, and Completing a Site
1. Tap any site card to open **Site Details**.
2. Use the four tabs inside **Site Details** to manage everything for that site:
   - **Overview** – Site photo, location, dates, status, **Project Budget** (Total Budget, Remaining, and spending chart), and **View Full Report**.
   - **Labour** – View daily attendance for a selected date, tap **Add** / **Edit** to record attendance, or tap **Weekly Report**.
   - **Materials** – View **Stock**, **Purchases**, and **Movements**, or tap **Add Purchase**.
   - **Expenses** – View site budget summary, **Cash Book** entries, and site expenses.
3. Tap the **three-dot menu** in the top-right corner of **Site Details** to:
   - **Edit Site** – Update site details and tap **Save Changes**.
   - **Mark as Completed** – Close the project when finished. *(Completed sites become read-only for new entries until you tap **Reopen** or **Reopen Site (Active)**.)*
   - **Delete Site** – Remove the site after confirmation.

> *[Screenshot Placeholder: Sites List, Create Site Form, and Site Details Overview]*

---

## 4. Attendance & Daily Labour Management

> **Important Note:** The GRN app records daily attendance by **trade and worker role counts** (for example, number of Masons or Helpers) rather than by individual worker names.

### 4.1 Recording Daily Labour Attendance
You can open **Labour Attendance** from the **Home** dashboard (**Labour** card), from **More → Labour Attendance**, or from **Site Details → Labour** tab (**Add** or **Edit**).

1. Select the **Site** at the top.
2. Choose the **Date** using the left/right arrows or tap the date to open the calendar.
3. Select a **Trade** tab: **Masonry**, **Painting**, **Electrical**, **Plumbing**, **Carpenter**, or **Others**.
4. **Enter Worker Counts (Wage Rate Mode):**
   - Select the shift length (**0.5 Shift**, **1 Shift**, **1.5 Shifts**, or **2 Shifts**).
   - Tap **+** or **−** next to each role (such as **Mason**, **Male Helper**, **Female Helper**, **Painter**, **Electrician**, **Plumber**, **Carpenter**, **Bar Bender**, **Welder**, **Tile / Flooring**) to set how many workers worked that shift.
   - To adjust a role's daily wage for that entry, tap the rate shown on the role row, enter the new `Wage (₹/shift)`, and tap the checkmark.
5. **Lump Sum Mode (Optional for Electrical, Plumbing, Carpenter, Others):**
   - Switch **Entry Mode** from **Wage Rate** to **Lump Sum**.
   - Enter **Persons**, **Shift Details**, **Labour Days**, and the **Amount**.
6. Check the bottom bar showing **Total Workers** and **Total Daily Wages**.
7. Tap **Save Attendance** (or **Reset** to undo unsaved changes).
8. **After saving:** The daily labour record is saved for that site and date, and immediately updates dashboard totals, site budgets, and weekly salary reports. You can reopen the same date anytime to edit it.

### 4.2 Updating Default Site Wage Rates
Inside **Site Details**, you can update default daily wage rates for all worker roles on that site using **Update Site Daily Wage Rates** and tapping **Save Rates**.

> *[Screenshot Placeholder: Labour Attendance Screen with Trade Tabs, Shift Selector, and Save Attendance Footer]*

---

## 5. Weekly Labour Salary Reports

To check weekly labour totals calculated from saved daily attendance:

1. Open **More → Weekly Salary**, or tap **Weekly** from **Labour Attendance**, or tap **Weekly Report** from **Site Details → Labour**.
2. Select the **Site** at the top.
3. Use the left/right arrows on the week bar to choose the week.
4. *(Optional)* Filter by **All Trades** or a specific trade, and choose the **Weekly Holiday** day (default: **Sun**).
5. Review the calculated sections:
   - **Masonry — Weekly Attendance & Salary** (day-by-day Mason, Male, Female counts and cost).
   - **Painting Labour** (Days Worked, Total Worker-Shifts, Latest Daily Wage, Total Painting Cost).
   - **Other Trades (Wage & Lump Sum)** (Electrical, Plumbing, Carpenter, Others).
   - **Total Weekly Labour Cost** at the bottom. *(Note: This shows calculated salary from attendance; it does not automatically mark salaries as paid.)*
6. Tap **Export PDF** or **Export Excel** at the bottom to download or share the report.

> *[Screenshot Placeholder: Weekly Labour Salary Screen with Masonry Table and Export Buttons]*

---

## 6. Expense Management

Use **Expenses** to record non-material, non-labour site costs such as transport, fuel, equipment rental, or refreshments.

### 6.1 Viewing & Filtering Expenses
1. Open **Expenses** from the **Home** dashboard (**Expenses** card), **More → Expenses**, or **Site Details → Expenses** tab.
2. Select a **Site** (or **All Sites**).
3. Use the search bar and filters for **Category**, **Period** (**All Time**, **This Month**, **Last Month**, **This Week**, **Today**, **Custom Range**), and **Payment Status** (**All**, **Paid**, **Pending**).

### 6.2 Adding an Expense
1. Tap **Add Expense** at the bottom.
2. Fill in the details:
   - **Expense Title** *(Required)* – Short description of the expense.
   - **Amount (₹)** *(Required)* – Enter the amount.
   - **Category** *(Required)* – Choose from the category list (e.g., `Transport`, `Fuel`, `Equipment Rental`, `Tools`, `Electricity`, `Water`, `Food / Refreshments`, `Miscellaneous`, etc.).
   - **Assigned Site** *(Required)* – Automatically set if opened from a site, or select a site.
   - **Payment Status** – Choose **Paid** or **Pending**.
   - **Expense Date** *(Required)* – Select the date.
   - **Optional Details** – Expand to add **Vendor**, **Reference / Bill Number**, and **Notes**.
3. Tap **Save Expense** (or **Cancel**).
4. **After saving:** An **Expense Added** (or **Saved Locally** if offline) confirmation appears. Tap **Done**. The site's total expenses and remaining budget update automatically.

### 6.3 Updating or Deleting an Expense
1. Tap any expense card to open **Expense Details**.
2. Tap the **three-dot menu** in the top right to **Edit Expense** (make changes and tap **Save Changes**) or **Delete Expense**.

> *[Screenshot Placeholder: Expenses List and Add Expense Form]*

---

## 7. Material Management

Use **Materials** to track material purchases, available site stock, and material usage or returns.

### 7.1 Checking Material Availability & Movements
1. Open **Materials** from the **Home** dashboard (**Materials** card), **More → Materials**, or **Site Details → Materials** tab.
2. Select a **Site** at the top.
3. Switch between the three tabs:
   - **Stock** – Shows each material's available quantity on site.
   - **Purchases** – Shows all recorded material purchase entries.
   - **Movements** – Shows the history of stock usage, returns, and adjustments.
4. Use the search bar or category chips to filter materials.

### 7.2 Adding a Material Purchase
1. Tap **Add Purchase** at the bottom of the **Materials** screen.
2. Fill in the fields:
   - **Material Name** *(Required)* – e.g., `Ramco Cement Grade 43`.
   - **Category** *(Required)* – Select a category (e.g., `Cement`, `Steel`, `Sand`, `Bricks & Blocks`, `Electrical`, `Plumbing`, etc.). You can also tap **Add Category** inside the selector to create a new category.
   - **Unit** *(Required)* – Select a unit (e.g., `Bags`, `Kg`, `Tonnes`, `Nos`, `Sq Ft`, `Litres`, etc.).
   - **Site** *(Required)* – Choose the site (or it is pre-filled if opened from a site).
   - **Total Stock / Quantity** *(Required)* – Enter the purchased quantity.
   - **Optional / Procurement Details** – Enter unit price, supplier, purchase date, and notes.
3. Tap **Save Material** (or **Cancel**).
4. **After saving:** A **Material Added** (or **Saved Locally**) dialog appears. Tap **Done**. Both **Stock** and **Purchases** update immediately.

### 7.3 Recording Material Movements (Usage, Return, Adjustment)
1. On the **Stock** tab, tap the stock update action on a material card to open **Update Stock**.
2. Choose the movement type:
   - **USAGE** – Record material used on site (cannot exceed available quantity).
   - **RETURN** – Record unused material returned to stock.
   - **ADJUSTMENT** – Choose **+ Increase** or **− Decrease** to correct stock counts.
3. Enter the quantity and optional remarks, then save.
4. **After saving:** Available stock updates immediately and a new entry appears in the **Movements** tab.

### 7.4 Editing or Deleting a Purchase
Open a purchase from the **Purchases** tab (or tap **Material Details**) and use the **three-dot menu** to **Edit Material** (**Save Changes**) or **Delete Material**.

> *[Screenshot Placeholder: Materials Stock Tab and Update Stock Modal]*

---

## 8. Site Cash Management (Accounts / Cash Book)

Use **Accounts (Ledger & Cash Book)** to track cash received on site and cash spent.

### 8.1 Viewing Available Cash & Transaction History
1. Open **More → Accounts**, or go to **Site Details → Expenses** tab and scroll to the **Cash Book** section.
2. Select a **Site** at the top.
3. The summary card shows **Total Inward**, **Total Outward**, and **Available Balance**.
4. Filter transactions using **ALL**, **INWARD**, or **OUTWARD** tabs, search by description, or filter by **From Date** and **To Date**.

### 8.2 Recording a Cash Transaction
1. Tap **Add Transaction** (from the Cash Book screen or Site Details).
2. Choose **Transaction Type**:
   - **INWARD** – *Money received* (e.g., cash advance from office).
   - **OUTWARD** – *Money spent* (e.g., local site cash payment).
3. Enter:
   - **Date** *(Required)* – `DD/MM/YYYY`.
   - **Particulars** *(Required)* – Clear description, e.g., `Advance` or `JCB earth work`.
   - **Amount (₹)** *(Required)* – Enter the amount.
4. Tap **Save Transaction** (or **Cancel**).
5. **After saving:** You return to the Cash Book list, and the **Available Balance** updates immediately.

### 8.3 Updating or Deleting a Transaction
Tap the action menu on any transaction card to **Edit Transaction** (tap **Update Transaction** to save) or delete the entry.

> *[Screenshot Placeholder: Cash Book Summary & History and Add Transaction Form]*

---

## 9. Reports & Exports

Use the **Reports** tab to analyze costs across sites and export summaries.

### 9.1 Viewing Reports & Using Filters
1. Tap the **Reports** tab at the bottom.
2. Select a **Site** (All Sites or a specific site) at the top.
3. Tap the **Period** selector to choose **Daily**, **Weekly**, **Monthly**, **All Time**, or **Custom** (where you can pick **From** and **To** dates).
4. Switch between the four report tabs:
   - **Site-wise** – Shows the **Cost Distribution** donut chart (Labour, Materials, Expenses) and a **Site Summary** list. Tap any site row to open its **Site Details**.
   - **Material** – Shows total **Material Purchases** value and **Stock & Usage Summary** per item.
   - **Labour** – Shows labour cost and trade-wise breakdown.
   - **Expense** – Shows the **Expense Category Summary** donut chart and **Category Breakdown** (with **Paid** and **Pending** totals).

### 9.2 Downloading and Sharing Reports
At the bottom of the **Reports** screen, tap:
- **Export PDF** – Generates a formatted PDF report that you can save or share.
- **Export Excel** – Generates a CSV spreadsheet file ready to open in Excel or share.

> *[Screenshot Placeholder: Reports Screen with Site-wise Donut Chart and Export Buttons]*

---

## 10. Notifications, Smart Search & Offline Sync

### 10.1 Viewing Notifications
1. Tap the **Bell icon** on the **Home** header.
2. Filter alerts by **All**, **Unread**, **Material**, **Expense**, or **Attendance**.
3. Tap any notification to mark it as read and jump directly to the related site or module.
4. You can also mark all as read or delete individual notifications.

### 10.2 Searching Across Records (Smart Search)
1. Go to **More → Smart Search**.
2. Type a keyword (material name, supplier, category, or expense title).
3. Switch between **Purchases**, **Stock**, and **Expenses** tabs to view matching records across all sites. Tap a result to open it.

### 10.3 Managing Offline Changes (Data Synchronization)
You can continue adding sites, attendance, materials, expenses, and cash entries even without internet.
1. Go to **More → Data Synchronization**.
2. If you have pending or failed items, a badge shows the count.
3. Once connected to the internet, tap **Sync Now** (or **Retry Failed**) to upload saved offline changes.

> *[Screenshot Placeholder: Notifications Screen, Smart Search, and Data Synchronization Sheet]*

---

## 11. Profile, Account & Signing Out

### 11.1 Accessing My Account
Tap your **Profile Avatar** in the top-right corner of the **Home** screen to open **My Account**. From here you can open:
- **My Profile** – View your profile photo, **Full Name**, **Email**, Google authentication status, and **Account ID** (tap the copy icon to copy your Account ID). Tap **Full Name** to update your display name.
- **About GRN** – View app version (`1.0.0`) and company information.
- **Sign Out** – Log out of your account.

### 11.2 How to Log Out
1. Open **My Account** (tap your avatar on **Home**) or open **More → Profile**.
2. Tap **Sign Out**.
3. Confirm when prompted. You will be returned to the **Team Portal** sign-in screen.

> **Note:** The current version of the app does not include a separate Settings screen for theme switching or notification preferences.

---

## 12. Recommended Daily Usage Workflow

Follow this simple routine each day to keep every site's records accurate:

1. **Morning – Open & Check**
   - Open **GRN** and check the **Home** dashboard for active sites.
   - Tap the **Bell icon** to review any unread notifications.
   - If you were offline yesterday, open **More → Data Synchronization** and tap **Sync Now**.
2. **Mid-Day – Materials & Cash**
   - When materials arrive on site, open **Site Details → Materials → Add Purchase** to log the delivery.
   - When materials are issued for work, open **Stock** and record a **USAGE** movement.
   - When cash is received or spent on site, open **Accounts (Cash Book)** and tap **Add Transaction** (**INWARD** or **OUTWARD**).
3. **Afternoon / Evening – Attendance & Expenses**
   - Open **Labour Attendance** (or **Site Details → Labour → Add/Edit**), select the site and today's date, and enter worker counts by trade and shift (or **Lump Sum** where applicable). Tap **Save Attendance**.
   - Record any transport, fuel, tools, or site bills under **Expenses → Add Expense**.
4. **End of Day / End of Week – Review & Export**
   - Check **Site Details → Overview** to review remaining project budget.
   - At the end of the week, open **Weekly Salary** to review weekly labour totals and tap **Export PDF** or **Export Excel** to share with the office.
   - Use **Reports** anytime for site-wise, material, labour, and expense summaries.

---

## 13. Feature Availability & Verification Notes

To ensure complete accuracy against the current GRN Construction codebase (version `1.0.0`):

- **Individual Worker Directory & Individual Salary Payments:** Not available in the current app. Attendance and weekly salary calculations are managed by **trade/worker-role counts and shift rates**, not by individual worker names or payment status tracking.
- **Phone Number / OTP Sign-In:** A verification screen file exists internally in the project, but the active login screen only provides **Continue with Google**.
- **Settings Screen:** There is no user-facing Settings screen for dark mode, language, or notification toggles; legacy settings routes redirect to **My Account**.
- **Runtime Verification:** All screen names, button labels, field labels, categories, and workflows in this guide were verified directly from the current application source code. Live interactive walkthroughs on a running device/emulator and live screenshot captures were not executed in this documentation-only session.

---

## 14. Required Screenshots Checklist

Screenshots could not be captured directly from a live device in this documentation-only task. Capture the following screenshots from the latest build using dummy/non-sensitive data and place them in the corresponding sections above:

1. **Login Screen** – Showing **Team Portal** and **Continue with Google** button.
2. **Home Dashboard** – Showing period selector, 2×2 summary cards, **Site-wise Overview** chart, and **Active Sites**.
3. **Sites List & Create Site Form** – Showing search, status filter, **Add Site** button, and required form fields.
4. **Site Details (Overview Tab)** – Showing cover photo, project details, and **Project Budget** card.
5. **Labour Attendance** – Showing trade tabs, role counts, shift selector, and **Save Attendance** footer.
6. **Weekly Labour Salary** – Showing week selector, Masonry table, **Total Weekly Labour Cost**, and **Export PDF / Export Excel** buttons.
7. **Expenses List & Add Expense Form** – Showing filters, **Paid/Pending** status, and **Save Expense**.
8. **Materials (Stock Tab & Update Stock Modal)** – Showing available stock and **USAGE / RETURN / ADJUSTMENT** modal.
9. **Accounts (Cash Book)** – Showing **Total Inward**, **Total Outward**, **Available Balance**, and **Add Transaction** form.
10. **Reports** – Showing **Site-wise**, **Material**, **Labour**, **Expense** tabs and **Export PDF / Export Excel** bar.
11. **Notifications & Smart Search** – Showing filter tabs and search results.
12. **My Account & Profile** – Showing **My Profile**, **About GRN**, and **Sign Out**.
