import { get, put } from './db.js';
import { icon } from './icons.js';
import { runGuide } from './guide.js';
import { holdFocus } from './overlay.js';

// What each version brought, told once after the update, and kept in
// Settings. Every item is one line; one with a `guide` has a "Show me" that
// walks through it on the real screen (js/guide.js). `for` keeps an item to
// the people it concerns - a pensioner isn't told about GST.
//
// Add a version at the top with every release that changes something a
// user would notice. Plain words, no version jargon. Versions before 8.0
// are no longer listed.

const NOTES = [
  {
    version: '9.8.1',
    items: [
      {
        icon: 'card',
        title: "All policies in one tap",
        text: "Pick \"All policies\" as the cost of a payment and it is saved as money put away for them. Plan marks them paid by itself.",
      },
      {
        icon: 'history',
        title: "Saved for the year keeps up",
        text: "It now counts policies you marked paid yourself as well as money you moved, once each month.",
      },
    ],
  },
  {
    version: '9.8',
    items: [
      {
        icon: 'history',
        title: "Work money: tick what it paid",
        text: "Mark money in as paid back by your employer and a window asks which work costs it covers. \"Got it\" now uses a deposit you already saved, so the bank goes up once.",
      },
      {
        icon: 'card',
        title: "Card bills settle themselves",
        text: "A card's own \"payment received\" message for the whole bill marks it paid. Card faces now say when the bill is due.",
      },
      {
        icon: 'history',
        title: "Doubled money put right",
        text: "Work money or a payment that was counted on two rows is now one. Undo is in History.",
      },
    ],
  },
  {
    version: '9.7',
    items: [
      {
        icon: 'history',
        title: "A calmer History",
        text: "One picture at a time: where it went, which days, or a calendar. Tap a category or a day to see its payments.",
        guide: [{ view: 'transactions', target: '.mxh-sw', text: "Where, Days or Calendar. It opens the way you left it." }],
      },
      {
        icon: 'card',
        title: "Card spending counts in each category",
        text: "History now adds card and bank payments together. Before, its ring left the card out.",
      },
    ],
  },
  {
    version: '9.6',
    items: [
      {
        icon: 'summary',
        title: "Today shows the cost and category",
        text: "Each payment says where it is counted. Tap one to change it.",
        guide: [{ view: 'summary', target: '.mx-pay, .mx-rc, .mx-ptl', text: "Today's payments show their cost and category. Tap one to change either." }],
      },
      {
        icon: 'add',
        title: "Windows, not pages",
        text: "Add, Bank alerts, Import, Coach and more open over the screen you are on. Close, Back or a tap beside shuts them, and you are where you were.",
      },
      {
        icon: 'card',
        title: "Card payments are not counted twice",
        text: "A payment you wrote and the statement's line a day later are joined, once. History says so for a week, with Undo.",
      },
      {
        icon: 'bill',
        title: "ICICI Amazon Pay statements open again",
        text: "Import the December statement once more; its amounts are now read.",
      },
    ],
  },
  {
    version: '9.5',
    items: [
      {
        icon: 'plan',
        title: "A better Cost list",
        text: "Search, most used first, and what is left after this payment. Red means over. Same list in Bank alerts and History.",
        guide: [{ view: 'add', target: '#hv-next', text: "Type the amount, tap Next, then tap Cost." }],
      },
    ],
  },
  {
    version: '9.4.1',
    items: [
      {
        icon: 'plan',
        title: "Coming back to you, put right",
        text: "A payback now clears only the work bills you handed in. Bills not handed in stay owed in full.",
      },
    ],
  },
  {
    version: '9.4',
    items: [
      {
        icon: 'plan',
        title: "Extra spending carries over",
        text: "Spend past a set-aside cost and it starts lower next month, once. Tap the cost to let it go.",
        guide: [{ view: 'plan', target: '.hv-bill--aside .hv-bill__open, .hv-clist', text: "What is left, and what went last month." }],
      },
    ],
  },
  {
    version: '9.3',
    items: [
      {
        icon: 'wallet',
        title: "Moved money: say where it went",
        text: "On Add, a pasted bank message or an old payment in History, tap Moved. Pick the account it went to and what it was for. Both accounts change, and only what is beyond Plan's share comes off Left to spend.",
        guide: [{ view: 'add', target: '#hv-next', text: "Type the amount, tap Next, then tap Moved." }],
      },
      {
        icon: 'plan',
        title: "All policies as one choice",
        text: "The Cost list is grouped now. All policies sits on top with what is left this month, then what must be paid, then what is set aside.",
      },
      {
        icon: 'check',
        title: "Saved, left and extra",
        text: "Plan shows what you saved for your yearly policies this month and for the whole year. Extra fills the policy due first.",
        guide: [{ view: 'plan', target: '.pv-month, .renewals', text: "This month: needed, left and extra." }],
      },
      {
        icon: 'settings',
        title: "Settings in three folds",
        text: "Look and categories, Records, Help and privacy. Each one says what is inside.",
      },
      {
        icon: 'inbox',
        title: "Two payments that look the same",
        text: "When the bank's message cannot tell them apart, Kawach asks one question: is it a second one?",
      },
    ],
  },
  {
    version: '9.2.2',
    items: [
      {
        icon: 'inbox',
        title: "Same amount twice in a day",
        text: "Pay the same person the same amount in the morning and again at night, and both bank messages save. Kawach tells them apart by the bank's reference number or time.",
      },
    ],
  },
  {
    version: '9.2.1',
    items: [
      {
        icon: 'inbox',
        title: "A message already saved stays saved",
        text: "Paste a bank message you have already added and Kawach says so. It is not put back on the list, and the dot on + goes.",
      },
      {
        icon: 'inbox',
        title: "Close any waiting message",
        text: "Every message on Bank alerts has a cross. Tap it to take the message off the list. Nothing is saved.",
      },
    ],
  },
  {
    version: '9.2',
    items: [
      {
        icon: 'summary',
        title: "After Save, you are back on Summary",
        text: "Save a payment and Add closes. Summary says it was added and what is left to spend.",
      },
      {
        icon: 'wallet',
        title: "Several to add? Add them as a list",
        text: "Under Next on Add. One row for each payment: amount, where and category, with its cost behind a tap. The account and day are set once. Save all adds them together.",
        guide: [{ view: 'add', target: '#add-several', text: "More than one payment to add? Put them in one list here." }],
      },
      {
        icon: 'inbox',
        title: "Bank messages as one list",
        text: "Each message you paste is a row with a tick and its category. One Save adds the ticked ones. A card bill or money moved between your accounts still asks its question first.",
      },
    ],
  },
  {
    version: '9.1',
    items: [
      {
        icon: 'wallet',
        title: "Add: the amount first, then what it was",
        text: "Type the amount and press Next. The next step asks where, which of your costs it pays and its category, each from a list; the shop can stay empty.",
        guide: [{ view: 'add', target: '#hv-next', text: "Type the amount, then Next: cost and category are on the next step." }],
      },
      {
        icon: 'inbox',
        title: "A pasted SMS goes straight to Save",
        text: "Paste SMS opens on the second step with the amount and shop already filled. An amount that matches one of your costs is put in for you.",
      },
    ],
  },
  {
    version: '9.0',
    items: [
      {
        icon: 'home',
        title: "Summary: a new look",
        text: "Left to spend is the big figure on top. What is still to pay and today's payments sit under it; everything else opens from a one-line row.",
        guide: [{ view: 'summary', target: '.mx-sum', text: "Left to spend on top; tap a row to open what is behind it." }],
      },
      {
        icon: 'wallet',
        title: "Accounts: bank on top, cards as a wallet",
        text: "Your bank is the first line, your cards sit under it and open with a tap. Add account, Import and the order are one row under the list.",
        guide: [{ view: 'accounts', target: '.mx-acc', text: "Tap a card to open it." }],
      },
      {
        icon: 'bill',
        title: "Plan: the month as one bar",
        text: "The month's plan is the bar on top, by kind of cost. Costs, Budget and Goals are still the three parts under it.",
        guide: [{ view: 'plan', target: '.mx-plan', text: "The month by kind; your costs are under it." }],
      },
    ],
  },
  {
    version: '8.19',
    items: [
      {
        icon: 'bill',
        title: "Work costs, newest first",
        text: "Work costs lists every cost newest first, under a line per month with its total, the kind under each name. Ticking a bill as handed in no longer redraws the whole screen.",
        guide: [{ view: 'workreport', target: '.wr-body', text: "Newest first, a line per month. Tick a bill once you have handed it in." }],
      },
      {
        icon: 'wallet',
        title: "Say which work costs a payback is for",
        text: "When money in pays back work costs, Add lists the costs still owed and ticks the one that matches the amount; tick others if it is for them. \"Got it\" on a claim now clears that claim, not the oldest one.",
      },
    ],
  },
  {
    version: '8.14',
    items: [
      {
        icon: 'accounts',
        title: "Money and Loans on Accounts show your accounts again",
        text: "The Money and Loans tabs at the top of Accounts showed nothing. Each now lists its own accounts, and the tab you are on is only underlined.",
      },
    ],
  },
  {
    version: '8.11',
    items: [
      {
        icon: 'sync',
        title: "The opening stays until your screen is ready",
        text: "The first start after an update can be slow. The opening now stays until your screen is drawn: a light runs round the shield and a line fills as the new version arrives. If it takes very long it says so and offers Reload.",
      },
    ],
  },
  {
    version: '8.9.1',
    items: [
      {
        icon: 'sync',
        title: "No blank screen after an update",
        text: "When a new version arrives, the app now waits until your screen is drawn before it lifts the opening, and tries a screen once more if its code was still arriving. The safety cushion on Accounts no longer lists every cost by name: tap the count to see them.",
      },
    ],
  },
  {
    version: '8.9',
    items: [
      {
        icon: 'card',
        title: "Cards without a statement say so",
        text: "On Accounts, a card with no statement yet now reads \"add a statement to set dates\" instead of showing dates the app could only guess. Add one statement and its real cycle dates appear.",
      },
    ],
  },
  {
    version: '8.8.2',
    items: [
      {
        icon: 'bill',
        title: "Four small tidy-ups",
        text: "A loan's bar now fills as you pay it back, with the share in words; the rupees are inside the loan. Each renewal's monthly figure now adds up exactly to the total above it. Policies read as two short lines, and the gap at the top of Subscriptions is gone. No money figure changes.",
      },
    ],
  },
  {
    version: '8.8',
    items: [
      {
        icon: 'back',
        title: "Back goes the way you came",
        major: true,
        text: "Your phone's back button now follows your path: it closes what is open on top first (a sheet, a form, a list), then returns you to the screen you were on, at the same place. A screen opened from another has an arrow at the top left that does the same. Saving or cancelling a cost leaves you on that cost, and History no longer loses its month box when you tap History again.",
        guide: [{ view: 'plan', target: '.lg-coach', text: "Open Coach, or any screen from another one, and an arrow appears at the top left. It and your phone's back both return you the way you came." }],
      },
      {
        icon: 'bill',
        title: "Insurance and renewals are one list",
        major: true,
        text: "Plan shows each policy and yearly cost once, soonest first, with when it renews and what to put by each month. The total is at the top, with one line for where you keep the money. A policy's own page now also says how much to save each month and how much is saved so far. No figure changes.",
        guide: [{ view: 'plan', target: '.plan-ins', text: "Every renewal in one list, soonest first. Tap a policy to open it." }],
      },
      {
        icon: 'accounts',
        title: "Tick what your safety cushion counts",
        major: true,
        text: "Tap the bar under Safety cushion on Accounts and every cost opens with a tick box. Tick the ones you must pay; the months change at once.",
        guide: [{ view: 'accounts', target: '.cushion__count', text: "Tap here, then tick or untick a cost. Tap again to close." }],
      },
      {
        icon: 'clock',
        title: "Plan's red dot means something needs you",
        text: "It now lights only for a cost you pay from your bank or in cash that is due within two days, or has not been seen after its day. A cost your card charges by itself no longer lights it.",
      },
      {
        icon: 'tag',
        title: "Tidier rows and a clearer provident fund line",
        text: "Plan's bills are one line each again, with a long name cut short. The loan list on Accounts is tidy again. The provident fund line names the salary the money came from, and no interest is counted for a month that has not ended.",
      },
    ],
  },
  {
    version: '8.7',
    items: [
      {
        icon: 'accounts',
        title: "Safety cushion counts only what you must pay",
        major: true,
        text: "The months your savings would last are now worked out from the costs you cannot stop, not from everything on Plan. Rent, EMIs and insurance premiums count; subscriptions, set-asides and money you send home do not. Card bills due now are taken out of your savings first. The card names what it counts. To change one, open the cost on Plan and tap Edit, or edit the loan or policy, and use Count in safety cushion.",
        guide: [{ view: 'accounts', target: '.cushion__count', text: "This says how many costs are counted. Tap it to see them and tick or untick any." }],
      },
      {
        icon: 'bill',
        title: "One amount for your insurance premiums",
        major: true,
        text: "Yearly, half-yearly and quarterly costs are now one row on Plan, under Set aside this month, with the month's amount for all of them together. Open it to see each one, and move the whole amount to the account you keep it in with one payment. No figure changes.",
        guide: [{ view: 'plan', target: '[data-premiums-group]', text: "Tap the row to see each premium and the one button that moves them all." }],
      },
      {
        icon: 'accounts',
        title: "Provident fund waits for the salary",
        text: "A month's provident fund is now counted only once that month's salary day has passed. December's is added with the salary you get at the end of December, not on 1 December, so your balance can look lower than before until that day; the line under This month says when it comes. The year's interest is likewise added on 31 March, no longer on 1 March.",
        guide: [{ view: 'accounts', target: '.account-row--pf', text: "Tap the provident fund: the first line says whether this month's money is in or when it comes." }],
      },
      {
        icon: 'clock',
        title: "Long lines are read in full",
        text: "A loan's line on Accounts, a bill's name on Plan and the Safety cushion's heading are no longer cut off or broken: they take a second line when they need one.",
      },
    ],
  },
  {
    version: '8.6',
    items: [
      {
        icon: 'chart',
        title: "The month chart on Summary reads at a glance",
        major: true,
        text: "The picture under Left to spend is now one thin bar for the whole month: how much of your budget is gone, with a mark where an even pace would have got to by today. The bar is blue while you are short of the mark, amber past it and red once the budget is used up. Under it, one column for each day against an even day. One huge day, like an EMI or a fee on the 1st, is cut and named, and no longer flattens the rest. Press and slide along it to read each day.",
        guide: [{ view: 'summary', target: '.lg-chart', text: "The bar is the share of your budget gone; the mark is where an even pace would be today. The columns are each day. Press and slide along it to read a day." }],
      },
      {
        icon: 'clock',
        title: "Say where your renewal money is kept",
        text: "On Plan, under Renewals, choose where you keep the money you put by for yearly costs: one of your savings accounts, or somewhere else if you tick it yourself (a chit fund, gold, cash). Under it Kawach lists the last months: moved, part or missed, worked out from the money that really reached that account. If this month has not moved yet there is one quiet line with Move it, and from the 5th one quiet row on Summary's To do, which Later hides for 3 days. Nothing here changes Left to spend, and it is never a notification.",
        guide: [{ view: 'plan', target: '.renewals', text: "Choose where renewal money is kept. Below it, each month shows moved, part or missed. Move it writes the move in both accounts." }],
      },
    ],
  },
  {
    version: '8.5.1',
    items: [
      {
        icon: 'tag',
        title: "Pick a commitment and the category follows",
        text: "When you say a payment counts towards a commitment (on a bank alert, on Add, in History, or from a note on Summary), the payment takes that commitment's category if it has one and the payment has none yet. A category you chose yourself is never changed.",
        guide: [{ view: 'add', target: '#hv-next', text: "Type the amount and press Next: pick the cost there and the category fills in from it, unless you already chose one." }],
      },
      {
        icon: 'plan',
        title: "Plan's check lists stay open while you work through them",
        text: "On Plan, the lines that say costs may be on your list twice, or payments look like they repeat, used to close after you removed or added the first one, which hid the rest. They now stay open until every entry is dealt with.",
        guide: [{ view: 'plan', target: '#plan-layers', text: "Under Costs, a line that says costs may be on your list twice stays open while you remove them one by one." }],
      },
    ],
  },
  {
    version: '8.5',
    items: [
      {
        icon: 'card',
        title: "A card can tell you when another card earns more",
        major: true,
        text: "On a card's form, under Credit limit, type what it earns most on: a category and a percent (for example Food & Dining 5). When you add a payment and tap a category, one quiet line says if another card of yours has a better rate you typed, with a button: Use that card. It only uses what you type. Kawach never looks up card offers, and nothing changes unless you press the button.",
        guide: [{ view: 'add', target: '#hv-next', text: "Type the amount and press Next, then pick a category: if another card of yours earns more on it, a line under it says so, with a Use button." }],
      },
      {
        icon: 'clock',
        title: "How much to put by each month for yearly costs",
        text: "Under Renewals on Plan, a new line at the top, Save each month, adds up the monthly slice of every yearly, half-yearly and quarterly cost (a premium, a subscription). Each cost says its slice and how much that adds up to so far. A cost you added part-way through its year also says how much is still short by its due date. Nothing moves and no figure changes: your budget already takes these slices out.",
        guide: [{ view: 'plan', target: '.renewals', text: "The top line is what to put by every month for all your yearly costs. Each cost shows its slice and what is put by so far." }],
      },
      {
        icon: 'accounts',
        title: "Provident fund says where this month's money comes from",
        text: "Open your provident fund on Accounts: a new line, This month, says whether this month's contribution is from your payslip, assumed the same as last month's payslip, already inside your passbook balance, or not added yet and why. This month still counts when it is assumed. The line under the fund's name now also says how many months were assumed, and is no longer cut off on a small phone.",
        guide: [{ view: 'accounts', target: '.account-row--pf', text: "Tap the provident fund: the first line says where this month's money comes from." }],
      },
      {
        icon: 'card',
        title: "A set-aside cost can reset on a day you choose",
        text: "For a set-aside cost paid from Any card or account, Plan now asks Resets on day. Leave it empty for the 1st of every month, or type a day from 2 to 28 and the amount starts fresh on that day. Pick one card instead and it shows that card's own cycle dates, with nothing to type.",
        guide: [{ view: 'plan', target: '#plan-layers', text: "Add a set-aside cost: pick Any card or account to type the day it resets, or pick a card to follow its cycle." }],
      },
    ],
  },
  {
    version: '8.3',
    items: [
      {
        icon: 'inbox',
        title: "An EMI on a card statement is asked about, never added by itself",
        major: true,
        text: "When a card statement has an EMI line (5 of 12, say), the import now asks: Add it to Plan, or Not a monthly cost. Nothing is added until you say. One an earlier statement added without asking shows Keep it on Plan or Remove it from Plan. Not answered means nothing changes and the next statement asks again; No is remembered; Undo takes either answer back.",
        guide: [{ view: 'plan', target: '#plan-layers', text: "Costs: an EMI from a card statement appears here only after you said Add it to Plan." }],
      },
      {
        icon: 'card',
        title: "Plan says which dates a cost counts over",
        text: "Paid from is now asked up front when you add or edit a cost, with one line under it: from the 1st to the last day of each month for a bank or cash, or your card's own cycle (for example 26 Nov to 25 Dec) when it is paid by card. The line shows the dates the figures really use.",
        guide: [{ view: 'plan', target: '#plan-layers', text: "Add a cost, or tap one to edit: Paid from now says which dates it counts over." }],
      },
      {
        icon: 'card',
        title: "Summary, the import review and Plan are tidier",
        text: "When you are over budget, Summary says it once: the red tag, then one line of what to do and the money in the bank. The longer forecast opens under Details. Kept back has no arrow beside it any more; tap it as before to see what is left of each amount set aside. In the import review, the category box shows its whole name and the account box its whole prompt on a small phone.",
      },
    ],
  },
  {
    version: '8.2.1',
    items: [
      {
        icon: 'card',
        title: "Each card shows what you spent this cycle",
        text: "A card where you had paid part of an earlier bill before its statement came could show ₹0 spent this cycle, even with new spending on it. A part-payment now settles the bill it was paid for, and the card shows the full amount spent since its last statement.",
      },
    ],
  },
  {
    version: '8.2',
    items: [
      {
        icon: 'alert',
        title: "The notices at the top of Plan can be dismissed",
        text: "\"Over its limit\" and \"December is short\" now have a ✕. Tap it and the notice goes, on every phone you use Kawach on. It comes back only if the problem gets clearly worse (more than a tenth and ₹100 bigger) or after 30 days if it is still true.",
      },
      {
        icon: 'delete',
        title: "Remove this commitment works again",
        text: "Holding \"Hold to remove\" used to close the question and leave the commitment where it was. It now removes it, on every phone you use Kawach on. Payments already saved are not touched.",
      },
      {
        icon: 'sync',
        title: "The syncing icon at the top stays in place",
        text: "While Kawach was syncing, the little arrows at the top drifted upward as they turned. They now turn on the spot, and so does the tick that follows.",
      },
      {
        icon: 'sun',
        title: "The light look dims much less when left alone",
        text: "After thirty quiet seconds the light look used to fade to a grey film (14%). It now dims by 4%, so the cream and white stay cream and white. The dark look is unchanged.",
      },
    ],
  },
  {
    version: '8.1.2',
    items: [
      {
        icon: 'wallet',
        title: "A cost named with a bank's name no longer takes other people's payments",
        text: "A cost worded with a bank name, like \"SBI\", also took any payment whose UPI id or bank code merely contained those letters. Small payments to other people could count towards that cost, so Plan showed more paid than was really sent. A bank name now counts only when the bank is named on its own in the payment.",
      },
    ],
  },
  {
    version: '8.1.1',
    items: [
      {
        icon: 'wallet',
        title: "A card bill no longer leaves your bank balance twice",
        text: "If you marked a card bill paid and then imported the bank statement, the statement's own line for that payment was counted as a second payment, so In bank could show less than the statement's closing balance. The bank's line now counts and your marked payment is kept out of the sum, so the balance matches the statement. HDFC NetBanking card payments are also recognised as card payments, which settles the card's bill.",
      },
    ],
  },
  {
    version: '8.1',
    items: [
      {
        icon: 'inbox',
        title: "Import asks before it pairs two payments that may differ",
        major: true,
        text: "When a statement line has the same amount as a payment you wrote, but a day or two apart, Kawach no longer decides for you. It shows both, side by side, and asks: the same payment, a different one, or leave both for later. Yes keeps your note and category and uses the bank's date; No keeps both payments and never asks about that pair again. Same amount on the same day still pairs on its own.",
      },
      {
        icon: 'clock',
        title: "A cost not seen yet is no longer called late",
        text: "On Plan and Summary, a fixed cost the app has not seen paid reads \"Not seen yet. Paid another way? Tap to say\" in plain text, not a red Late or Overdue. Card bills still say Overdue, and people who owe you still say late.",
        guide: [{ view: 'plan', target: '#plan-layers', text: "Costs: a fixed cost not matched to a payment says Not seen yet; tap it to mark it paid." }],
      },
      {
        icon: 'wallet',
        title: "Set-asides say how much is used and how much is still set aside",
        text: "A set-aside reads \"₹X used · ₹Y still set aside\", and when you spend past it \"₹X used · ₹Y more than planned\", with no red. The budget takes the whole amount out at the start of the month; what you do not use stays set aside and is not added back to Left.",
      },
    ],
  },
  {
    version: '8.0.2',
    items: [
      {
        icon: 'inbox',
        title: "Importing a statement no longer undoes what you set",
        text: "When a statement line replaces a payment you or a bank text had already saved, it now keeps everything you had set on it: the fixed cost it pays (rent stays paid, not late), the card bill it settles, the person, work cost and next-month flags. Before, importing again could turn rent into spending and bring paid bills back as unpaid.",
        guide: [{ view: 'plan', target: '#plan-layers', text: "Import a statement again: a fixed cost you had paid still shows as paid." }],
      },
      {
        icon: 'card',
        title: "A card bill is taken from your bank once",
        text: "If you paid a card bill and then used Mark bill paid for the same bill, the bank lost the money twice and could show a minus. The second copy is now set aside, a bill paid any other way shows as paid, and Mark unpaid takes back both.",
        guide: [{ view: 'accounts', target: '.lg-acclist', text: "Open a card: a bill you already paid reads Paid, and your bank balance counts it once." }],
      },
      {
        icon: 'wallet',
        title: "A set-aside named from a bank text now finds its card lines",
        text: "A set-aside such as Amazon Pay Balance, written from a text that says \"Spent On ... At AMAZON\", now also takes the Amazon lines on that card's statement, instead of counting them as extra spending.",
        guide: [{ view: 'plan', target: '#plan-layers', text: "Costs: a set-aside shows what is left of it as the card lines come in." }],
      },
      {
        icon: 'card',
        title: "Edit account: Type is a grid of buttons",
        text: "The six account types sit in a clean three-by-two grid, as in the design, and no label is cut off on a small phone.",
      },
      {
        icon: 'sun',
        title: "The sun and moon belong to Follow the sun",
        text: "Only Follow the sun draws a sun by day and a crescent moon at night. The other two choices are now called Light and Dark, and they show neither.",
        guide: [{ view: 'summary', target: '[data-hv-act=look]', text: "Tap the colour button: Follow the sun, then Light, then Dark." }],
      },
      {
        icon: 'eye',
        title: "The top of every screen is drawn as in the design",
        text: "A taller sky with its stars and one low hill, the title and buttons sitting at the bottom of it, and the small capital-letter labels (Left to spend, You hold, Commitments) that the design shows.",
      },
    ],
  },
  {
    version: '8.0.1',
    items: [
      {
        icon: 'card',
        title: "Card payments from your bank's app are read",
        text: "When you pay a card bill from the bank's own app, the text the card sends (\"payment received towards your card\") now works in Mark bill paid, as the bank's own text always did. A refund of the same amount is still refused.",
        guide: [{ view: 'accounts', target: '.lg-acclist', text: "Open a card, tap Mark bill paid and paste the text your bank sent." }],
      },
      {
        icon: 'eye',
        title: "Cards open smoothly",
        text: "A card, bank or person now opens and closes on the spot: nothing blinks and the rows around it stay still. The long cash sentence moved inside the opened Cash account, so the list is shorter. Lent and borrowed rows open again.",
        guide: [{ view: 'accounts', target: '.lg-acclist', text: "Tap any account: its details open in place." }],
      },
    ],
  },
  {
    version: '8.0',
    items: [
      {
        icon: 'eye',
        title: "A new look: Kawach 8.0",
        major: true,
        text: "Every screen is redrawn to be quieter and tighter: smaller type with small capital labels, flat cards with a hairline instead of glow, a plain hero on Summary, accounts as one flat list under tabs, and a slimmer bottom bar. The night colours are now ink blue with an ice-blue accent, and the day look is paper and pine. The sky behind the title is unchanged, and so are your numbers.",
        guide: [{ view: 'summary', target: '.lg-hero', text: "The same figures in the new look: Left to spend on top, the month's line and each day's spending under it." }],
      },
    ],
  },
];

// "3.1" > "3.0.1" > "3.0": the parts compare as numbers, a missing one as 0.
const newer = (a, b) => {
  const part = (v, i) => Number(v.split('.')[i] || 0);
  for (let i = 0; i < 3; i++) if (part(a, i) !== part(b, i)) return part(a, i) > part(b, i);
  return false;
};

// The notes for someone, from versions after the one they last saw.
export const filterNotes = (notes, profile, since = null) => notes.filter((n) => !since || newer(n.version, since))
  .map((n) => ({ ...n, items: n.items.filter((item) => !item.for || item.for(profile)) }))
  .filter((n) => n.items.length);
export const notesFor = (profile, since = null) => filterNotes(NOTES, profile, since);

// What the card shown after an update says: only the major overhauls (an item marked `major`), newest first and never more than
// three, so it is a short card with its button in view. Everything else is still in Settings, in the full list.
export const POPUP_MAX = 3;
export function popupNotes(notes) {
  const items = notes.flatMap((n) => n.items.filter((i) => i.major).map((i) => ({ item: i, version: n.version })));
  items.sort((a, b) => (newer(a.version, b.version) ? -1 : newer(b.version, a.version) ? 1 : 0));
  return items.length ? [{ version: '', items: items.slice(0, POPUP_MAX).map((x) => x.item) }] : [];
}

// The last version this device showed notes for. Kept on the device, like
// the other things only this phone needs to remember.
async function lastSeen() {
  const row = await get('syncMeta', 'notesSeen');
  return row ? row.value : null;
}
async function markSeen(version) {
  await put('syncMeta', { id: 'notesSeen', value: version }, { stamp: false });
}

// Once after an update: the new notes, if there are any for this person.
// Someone brand new has nothing to catch up on, so their first version is
// simply noted as seen. Phones from before notes existed last saw 1.10.
export async function showIfUpdated(current, profile, { isNew }) {
  const seen = await lastSeen();
  if (isNew && !seen) return markSeen(current);
  const notes = popupNotes(notesFor(profile, seen || '1.10'));
  await markSeen(current);
  if (notes.length) openNotes(notes, { title: "What's new" });
}

// The sheet itself: one line per item, a "Show me" where there's a guide.
export function openNotes(notes, { title }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'dialog-backdrop notes-backdrop';
  backdrop.innerHTML = `
    <div class="notes-sheet" role="dialog" aria-modal="true" aria-labelledby="notes-title">
      <p class="notes-title" id="notes-title">${title}</p>
      <div class="notes-body">${notes
        .map(
          (n) => `
        ${n.version ? `<p class="notes-version">Version ${n.version}</p>` : ''}
        ${n.items
          .map(
            (item, i) => `
          <div class="notes-item">
            <span class="notes-icon">${icon(item.icon) || icon('info')}</span>
            <span class="notes-text"><strong>${item.title}</strong><span>${item.text}</span></span>
            ${item.guide ? `<button type="button" class="btn-tiny notes-show" data-version="${n.version}" data-index="${i}">Show me</button>` : ''}
          </div>`
          )
          .join('')}`
        )
        .join('')}</div>
      <button type="button" class="btn-primary notes-close">Got it</button>
    </div>
  `;
  let release = () => {};
  const close = () => {
    document.removeEventListener('keydown', onKey);
    release();
    backdrop.remove();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  backdrop.querySelector('.notes-close').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelectorAll('.notes-show').forEach((btn) => {
    btn.addEventListener('click', () => {
      const note = notes.find((n) => n.version === btn.dataset.version);
      close();
      runGuide(note.items[Number(btn.dataset.index)].guide);
    });
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  release = holdFocus(backdrop, { initial: '.notes-close' });
}

