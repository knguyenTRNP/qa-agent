// This fixture accepts integer cents. Each refund must fit within the remaining balance.
export function refund(balance, amount) {
  if (![balance, amount].every(Number.isSafeInteger) || amount <= 0 || amount > balance)
    throw new RangeError('Invalid refund');
  return balance - amount;
}
