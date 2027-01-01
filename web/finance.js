function expenseReport(assets, today) {
  const paid = [],
    due = [];
  for (const a of assets) {
    for (const r of a.renewals || []) {
      if (r.amount != null)
        paid.push({
          name: a.name,
          category: a.category,
          date: r.date,
          amount: r.amount,
          currency: r.currency,
        });
    }
    if (
      !a.archived &&
      a.amount != null &&
      a.expireDate >= today &&
      a.expireDate.slice(0, 7) === today.slice(0, 7)
    )
      due.push({
        name: a.name,
        category: a.category,
        date: a.expireDate,
        amount: a.amount,
        currency: a.currency,
      });
  }
  paid.sort((a, b) => b.date.localeCompare(a.date));
  due.sort((a, b) => a.date.localeCompare(b.date));
  return {
    month: paid.filter((x) => x.date.startsWith(today.slice(0, 7))),
    year: paid.filter((x) => x.date.startsWith(today.slice(0, 4))),
    due,
    all: paid,
  };
}
function currencyTotals(list) {
  const totals = new Map();
  // 与金额显示精度一致，按十进制累加。
  for (const { amount, currency } of list) {
    const [digits, e] = amount.toExponential().split('e');
    const raw = digits.replace('.', '');
    const shift = Number(e) + 9 - raw.length;
    const units =
      shift >= 0
        ? BigInt(raw) * 10n ** BigInt(shift)
        : (BigInt(raw) + 5n * 10n ** BigInt(-shift - 1)) / 10n ** BigInt(-shift);
    totals.set(currency, (totals.get(currency) || 0n) + units);
  }
  return Array.from(totals, ([currency, units]) => ({ currency, amount: Number(units) / 1e8 })).sort(
    (a, b) => a.currency.localeCompare(b.currency)
  );
}
function cost(view = 'month') {
  const report = expenseReport(rows, dateAt());
  const titles = { month: '本月已付', year: '今年已付', due: '本月待续费', all: '全部已付' };
  const list = report[view];
  const summary = Object.entries(titles)
    .map(([key, title]) => {
      const total = currencyTotals(report[key])
        .map((x) => '<b>' + esc(money(x)) + '</b>')
        .join('');
      return (
        '<button class="bill" data-a="bills" data-id="' +
        key +
        '" aria-pressed="' +
        (view === key) +
        '"><span>' +
        title +
        '</span>' +
        (privacy ? '••••' : total || '<small>暂无金额</small>') +
        '</button>'
      );
    })
    .join('');
  const lines = list
    .map(
      (item) =>
        '<div class="row"><span class="grow">' +
        esc(item.name) +
        '<small>' +
        esc(category(item.category).name) +
        ' · ' +
        esc(item.date) +
        '</small></span><b>' +
        esc(money(item)) +
        '</b></div>'
    )
    .join('');
  root.innerHTML =
    '<div class="row title"><h1>费用统计</h1></div><div class="billGrid">' +
    summary +
    '</div><section class="panel ledger"><h2>' +
    titles[view] +
    '</h2><small>' +
    (view === 'due'
      ? '按本月尚未到期及今日到期的资产估算，不含已归档资产。'
      : '按续费记录中的实付金额统计，未填写金额的记录不计入。') +
    ' 各币种单独合计。</small><div class="rows">' +
    (privacy ? '<p>隐私模式已开启</p>' : lines || '<p>暂无记录</p>') +
    '</div></section>';
}
