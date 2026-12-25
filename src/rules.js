// What each account asks for each month to earn its bonus rate, read from the
// banks' own websites on the date shown. They change, so the app says when
// it was checked. Accounts that aren't here weren't checked.
//   text     what to do, in a few words
//   checked  the day it was read
//   sure     false when the bank's page left some doubt
//   steps    whether there's anything to do each month

/** What an account asks for each month, or null when nobody has checked it. */
export const ruleFor = ({ bank, account }) => RULES[bank]?.[account] ?? null;

export const RULES = {
  "AMP Bank": {
    "AMP Saver Account": { text: "Grow your balance by $250, not counting interest.", checked: "2026-12-24", sure: true, steps: true },
  },
  "ANZ": {
    "ANZ Plus Growth Saver": { text: "Grow your balance by $100 or more, not counting interest.", checked: "2026-12-24", sure: true, steps: true },
    "ANZ Progress Saver": { text: "One deposit of $10 or more, with no withdrawals or fees.", checked: "2026-12-23", sure: true, steps: true },
  },
  "Australian Military Bank": {
    "Online Saver": { text: "Make no withdrawals in the month.", checked: "2026-12-24", sure: false, steps: true },
  },
  "Australian Mutual Bank": {
    "Momentum Saver": { text: "Deposit $100+ by 5pm on the last day, with no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Auswide Bank": {
    "Bonus Plus Saver": { text: "Deposit any amount and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Bank Australia": {
    "Bonus Saver": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
    "mySaver": { text: "Deposit $10 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Bank First": {
    "Bonus Saver Account": { text: "Deposit $1 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "First Home Bonus Saver Account": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
    "Strong Start Saver": { text: "No monthly steps.", checked: "2026-12-23", sure: true, steps: false },
  },
  "Bank of Melbourne": {
    "Incentive Saver": { text: "Deposit and grow your balance by $50 (any amount if under 21).", checked: "2026-12-24", sure: true, steps: true },
    "Maxi Saver": { text: "No monthly steps. New accounts get a higher rate for 3 months.", checked: "2026-12-24", sure: false, steps: false },
  },
  "Bank of Queensland": {
    "Future Saver Account": { text: "Deposit $1,000+ to your Everyday Account and make 5 transactions.", checked: "2026-12-24", sure: true, steps: true },
    "Smart Saver Account": { text: "Deposit $1,000+ to your Everyday Account and make 5 transactions.", checked: "2026-12-23", sure: true, steps: true },
    "Bonus Interest Savings Account": { text: "Make no more than one withdrawal in the month.", checked: "2026-12-24", sure: false, steps: true },
  },
  "BankSA": {
    "Incentive Saver": { text: "Deposit and grow your balance by $50 (any amount if under 21).", checked: "2026-12-24", sure: true, steps: true },
    "Maxi Saver": { text: "No monthly steps. New accounts get a higher rate for 3 months.", checked: "2026-12-24", sure: false, steps: false },
  },
  "BankVic": {
    "Bonus Saver": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
  },
  "BankWAW": {
    "WAW Bonus Saver": { text: "Deposit $250 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Bankwest": {
    "Hero Saver": { text: "Grow your balance and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Bankwest Easy Saver": { text: "No monthly steps. New accounts get a higher rate for 4 months.", checked: "2026-12-24", sure: true, steps: false },
  },
  "BCU Bank": {
    "Boss Saver": { text: "Deposit $500+ to your Access Account and make 5 card purchases.", checked: "2026-12-24", sure: true, steps: true },
    "Power Saver": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Bendigo Bank": {
    "Bendigo Reward Saver": { text: "Deposit any amount and end the month with more than you started.", checked: "2026-12-19", sure: true, steps: true },
  },
  "Beyond Bank": {
    "Purple Bonus Saver": { text: "Deposit $50 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Border Bank": {
    "Bonus Saver Account": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Coastline Bank": {
    "Bonus Reward Saver": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Commonwealth Bank": {
    "GoalSaver": { text: "Deposit any amount and end the month with more than you started.", checked: "2026-12-23", sure: true, steps: true },
    "Youthsaver": { text: "Deposit any amount and end the month with more than you started.", checked: "2026-12-23", sure: true, steps: true },
    "NetBank Saver": { text: "No monthly steps. New accounts get a higher rate for 5 months.", checked: "2026-12-23", sure: true, steps: false },
  },
  "Community First Bank": {
    "Goal Saver": { text: "Deposit $50 by 6pm on the last day, with no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
  },
  "Credit Union SA": {
    "Bonus Savings Account": { text: "Deposit any amount and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Defence Bank": {
    "Max eSaver": { text: "Deposit any amount and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Firefighters Mutual Bank": {
    "Momentum Saver": { text: "Deposit $100+ by 5pm on the last day, with no withdrawals.", checked: "2026-12-24", sure: false, steps: true },
  },
  "First Option Bank": {
    "Bonus Saver": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: false, steps: true },
    "Kids Bonus Saver": { text: "Deposit $5 or more and make no withdrawals.", checked: "2026-12-24", sure: false, steps: true },
  },
  "Gateway Bank": {
    "Goal Saver": { text: "Grow your balance by $250, not counting interest.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Geelong Bank": {
    "Achieve Saver": { text: "Deposit $50 or more with no more than one withdrawal.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Great Southern Bank": {
    "Goal Saver": { text: "Move $500+ into Everyday Edge and make 5 settled card purchases.", checked: "2026-12-24", sure: true, steps: true },
    "Home Saver": { text: "Move $2,000+ into Everyday Edge and make 5 settled card purchases.", checked: "2026-12-24", sure: true, steps: true },
    "Future Saver": { text: "Grow your balance by $250, not counting interest.", checked: "2026-12-24", sure: true, steps: true },
    "Everyday Saver": { text: "No monthly steps.", checked: "2026-12-24", sure: true, steps: false },
  },
  "Greater Bank": {
    "Bonus Saver": { text: "Deposit any amount and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Life Saver": { text: "End the month with more than you started.", checked: "2026-12-24", sure: false, steps: true },
  },
  "Health Professionals Bank": {
    "Momentum Saver": { text: "Deposit $100+ by 5pm on the last day, with no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Heritage Bank": {
    "Target Bonus Account": { text: "Deposit any amount and make no withdrawals.", checked: "2026-10-23", sure: false, steps: true },
  },
  "Horizon Bank": {
    "Reward Saver": { text: "Deposit $50 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "HSBC": {
    "Bonus Savings Account": { text: "Grow your balance by $300 in the month.", checked: "2026-12-23", sure: false, steps: true },
  },
  "Hume Bank": {
    "Reward Saver": { text: "Deposit $10+ by 5pm on the last day, with no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "IMB Bank": {
    "Reward Saver Account": { text: "Deposit $50 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Reward Saver Kick Start": { text: "Deposit $20 or more and make no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
  },
  "ING": {
    "Savings Maximiser": { text: "Deposit $1,000+, make 5 card purchases and grow your balance.", checked: "2026-12-24", sure: true, steps: true },
    "Savings Booster": { text: "End the month at least $100 higher than the month before.", checked: "2026-12-23", sure: true, steps: true },
    "Savings Accelerator": { text: "No monthly steps.", checked: "2026-12-23", sure: true, steps: false },
  },
  "Macquarie Bank": {
    "Macquarie Savings Account": { text: "No monthly steps.", checked: "2026-12-23", sure: true, steps: false },
  },
  "ME Bank": {
    "HomeME": { text: "Deposit $2,000+ into your SpendME account from pay or another bank.", checked: "2026-12-24", sure: true, steps: true },
    "SaveME": { text: "Make 4 settled card purchases from your SpendME account.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Move Bank": {
    "Growth Saver": { text: "Deposit $200 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Bonus Saver": { text: "Deposit $200 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Online Saver": { text: "No monthly steps.", checked: "2026-12-24", sure: true, steps: false },
  },
  "The Mutual Bank": {
    "Bonus Saver": { text: "Deposit any amount and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "MyState Bank": {
    "Bonus Saver": { text: "Deposit $20 and make 5 settled card purchases.", checked: "2026-12-24", sure: false, steps: true },
  },
  "NAB": {
    "NAB Reward Saver": { text: "Deposit $1+ by the second last banking day, with no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
    "NAB iSaver": { text: "No monthly steps. New accounts get a higher rate for 4 months.", checked: "2026-12-23", sure: true, steps: false },
  },
  "Newcastle Permanent": {
    "Smart Saver Account": { text: "Grow your balance by any amount with no more than 2 withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Smart Saver Under 25s": { text: "Grow your balance by any amount with no more than 2 withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Online Savings Account": { text: "No monthly steps.", checked: "2026-12-24", sure: true, steps: false },
  },
  "Northern Inland Credit Union": {
    "Bonus Saver": { text: "Deposit $1 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "P&N Bank": {
    "Savvy Saver Account": { text: "Deposit $500+ to your & Transaction Account; make 5 card purchases.", checked: "2026-12-24", sure: true, steps: true },
    "Smart Saver Account": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "People First Bank": {
    "Dream Fund": { text: "End the month with more than you started, not counting interest.", checked: "2026-12-24", sure: true, steps: true },
    "Bonus Saver": { text: "Deposit any amount and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Online Saver Account": { text: "Make no withdrawals in the month.", checked: "2026-12-24", sure: true, steps: true },
    "Young Saver Account": { text: "Deposit $5 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Police Bank": {
    "Bonus Saver Account": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
    "Dynamo/Flex Account": { text: "Deposit $20 or more and make no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
  },
  "QBANK": {
    "Bonus Saver": { text: "Deposit $200 or more and make no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
  },
  "Qudos Bank": {
    "Bonus Saver": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Queensland Country Bank": {
    "Bonus Saver": { text: "Deposit $20 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Rabobank": {
    "PremiumSaver": { text: "Grow your balance by $200, on top of interest.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Regional Australia Bank": {
    "Savings Booster Account": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "St.George": {
    "Incentive Saver": { text: "Deposit and grow your balance by $50 (any amount if under 21).", checked: "2026-12-23", sure: true, steps: true },
    "Maxi Saver": { text: "No monthly steps. New accounts get a higher rate for 3 months.", checked: "2026-12-23", sure: false, steps: false },
  },
  "Summerland Bank": {
    "Bonus Saver": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Suncorp Bank": {
    "Growth Saver Account": { text: "Grow your balance by $200 with no more than one withdrawal.", checked: "2026-12-23", sure: true, steps: true },
  },
  "Teachers Mutual Bank": {
    "Momentum Saver": { text: "Deposit $100+ by 5pm on the last day, with no withdrawals.", checked: "2026-12-24", sure: true, steps: true },
  },
  "Ubank": {
    "Save Account": { text: "Grow your combined Save balance by $1 or more, not counting interest.", checked: "2026-12-24", sure: true, steps: true },
  },
  "UniBank": {
    "Momentum Saver": { text: "Deposit $100+ by 5pm on the last day, with no withdrawals.", checked: "2026-12-24", sure: false, steps: true },
  },
  "Unity Bank": {
    "Bonus Saver Account": { text: "Deposit $100 or more and make no withdrawals.", checked: "2026-12-23", sure: true, steps: true },
  },
  "Up": {
    "Up Saver": { text: "Make 5 card purchases. No withdrawals keeps the higher Grow rate.", checked: "2026-12-23", sure: true, steps: true },
    "Up Essentials Saver": { text: "Make 5 card purchases in the month.", checked: "2026-12-23", sure: true, steps: true },
  },
  "Virgin Money": {
    "Virgin Money Boost Saver": { text: "Deposit $1,000+ to your Go Account and make 5 transactions.", checked: "2026-12-23", sure: true, steps: true },
  },
  "Westpac": {
    "Westpac Life": { text: "Deposit any amount and grow your balance by the last business day.", checked: "2026-12-23", sure: true, steps: true },
    "Bump Savings": { text: "Deposit any amount and grow your balance by the last business day.", checked: "2026-12-24", sure: true, steps: true },
  },
};
