import {cents} from './finance.js';

export const loanTypes = new Set(['mortgage', 'personal_loan', 'auto_loan', 'student_loan']);
export const loanParts = [['principal', 'Principal'], ['interest', 'Interés'], ['insurance', 'Seguros'],
  ['property_tax', 'Contribuciones sobre la propiedad'], ['other_fees', 'Otros cargos']];

const moneyCents = value => Math.round(Number(value ?? 0) * 100);

export function loanDate(first, offset) {
  const [year, month, day] = first.split('-').map(Number);
  const firstOfMonth = new Date(first + 'T00:00:00Z');
  firstOfMonth.setUTCDate(1);
  firstOfMonth.setUTCFullYear(year, month - 1 + offset);
  const last = new Date(firstOfMonth);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  firstOfMonth.setUTCDate(Math.min(day, last.getUTCDate()));
  return firstOfMonth.toISOString().slice(0, 10);
}

export function loanTerms(plan, changes, date) {
  let annualRate = plan.annual_rate;
  let payment = moneyCents(plan.monthly_payment);
  for (const change of changes) {
    if (change.effective_date > date) break;
    annualRate = change.annual_rate;
    if (change.monthly_payment != null) payment = moneyCents(change.monthly_payment);
  }
  return {annualRate, payment};
}

export function loanInstallment(plan, changes, date, balance) {
  const {annualRate, payment} = loanTerms(plan, changes, date);
  const insurance = moneyCents(plan.insurance);
  const property_tax = moneyCents(plan.property_tax);
  const other_fees = moneyCents(plan.other_fees);
  const rateUnits = BigInt(Math.round(Number(annualRate) * 10000));
  const interest = Number((BigInt(balance) * rateUnits + 6000000n) / 12000000n);
  const principal = Math.max(0, Math.min(balance, payment - insurance - property_tax - other_fees - interest));
  return {principal, interest, insurance, property_tax, other_fees};
}

export const loanTotal = parts => loanParts.reduce((total, [key]) => total + parts[key], 0);

export function loanProjection(plan, changes, paidDates, currentBalance, extra = {}) {
  const paid = new Set(paidDates);
  const installments = [];
  const startingBalance = Math.max(0, moneyCents(currentBalance));
  let balance = Math.max(0, startingBalance - (extra.once ?? 0));
  let interest = 0;
  let termBalance = balance;
  let shortfall = false;
  let nextDue;
  for (let index = 0; index < 600 && balance > 0; index++) {
    const due = loanDate(plan.first_due, index);
    if (paid.has(due)) continue;
    nextDue ??= due;
    const parts = loanInstallment(plan, changes, due, balance);
    const {payment} = loanTerms(plan, changes, due);
    if (loanTotal(parts) > payment) {
      shortfall = true;
      break;
    }
    const extraPayment = Math.min(balance - parts.principal, extra.monthly ?? 0);
    balance -= parts.principal + extraPayment;
    interest += parts.interest;
    installments.push({due, parts, end: balance});
    if (index < plan.remaining_months) termBalance = balance;
  }
  if (shortfall) termBalance = balance;
  return {installments, interest, balance, termBalance, shortfall, nextDue, payoff: balance ? null : installments.at(-1)?.due,
    startingBalance};
}

export function loanAmounts(values) {
  return Object.fromEntries(loanParts.map(([key]) => [key, cents(values[key] || '0')]));
}
