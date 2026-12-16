/**
 * Charts Module
 * Chart.js views for the cashflow dashboard:
 *  - category breakdown (doughnut, expense or income)
 *  - daily cashflow (grouped bars, money in vs money out)
 *  - 6-month cashflow trend (bars + net line)
 */

const INCOME_COLOR = "#10B981";
const EXPENSE_COLOR = "#F43F5E";
const NET_COLOR = "#439CD1";

let categoryChart = null;
let dailyChart = null;
let trendChart = null;

function getThemeColors() {
  const isDark = document.documentElement.classList.contains("dark");
  return {
    text: isDark ? "#94a3b8" : "#64748b",
    grid: isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(15, 23, 42, 0.06)"
  };
}

function currency(value) {
  return `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function legendOptions(colors) {
  return {
    display: true,
    position: "top",
    align: "end",
    labels: {
      color: colors.text,
      boxWidth: 8,
      boxHeight: 8,
      usePointStyle: true,
      pointStyle: "circle",
      padding: 12
    }
  };
}

/** Initialize all charts (safe to call repeatedly) */
export function initCharts() {
  if (categoryChart && dailyChart && trendChart) return;
  initCategoryChart();
  initDailyChart();
  initTrendChart();
}

function initCategoryChart() {
  const ctx = document.getElementById("categoryChart");
  if (!ctx) return;

  categoryChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: [],
      datasets: [{
        data: [],
        backgroundColor: [],
        borderWidth: 0,
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "68%",
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: context => {
              const value = Number(context.raw) || 0;
              const total = context.dataset.data.reduce((sum, item) => sum + (Number(item) || 0), 0);
              const share = total > 0 ? ((value / total) * 100).toFixed(1) : "0.0";
              return `${context.label}: ${currency(value)} (${share}%)`;
            }
          }
        }
      }
    }
  });
}

function initDailyChart() {
  const ctx = document.getElementById("dailyChart");
  if (!ctx) return;
  const colors = getThemeColors();

  dailyChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: [],
      datasets: [
        {
          label: "Money in",
          data: [],
          backgroundColor: "rgba(16, 185, 129, 0.85)",
          borderColor: INCOME_COLOR,
          borderWidth: 1,
          borderRadius: 4,
          borderSkipped: false
        },
        {
          label: "Money out",
          data: [],
          backgroundColor: "rgba(244, 63, 94, 0.8)",
          borderColor: EXPENSE_COLOR,
          borderWidth: 1,
          borderRadius: 4,
          borderSkipped: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: legendOptions(colors),
        tooltip: {
          callbacks: {
            label: context => `${context.dataset.label}: ${currency(context.raw)}`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: colors.text,
            maxTicksLimit: window.innerWidth < 640 ? 7 : 15,
            maxRotation: window.innerWidth < 640 ? 60 : 45,
            autoSkip: true
          }
        },
        y: {
          beginAtZero: true,
          grid: { color: colors.grid },
          ticks: {
            color: colors.text,
            callback: value => `₱${Number(value).toLocaleString("en-PH")}`
          }
        }
      }
    }
  });
}

function initTrendChart() {
  const ctx = document.getElementById("trendChart");
  if (!ctx) return;
  const colors = getThemeColors();

  trendChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: [],
      datasets: [
        {
          type: "bar",
          label: "Income",
          data: [],
          backgroundColor: "rgba(16, 185, 129, 0.85)",
          borderRadius: 4,
          borderSkipped: false,
          order: 2
        },
        {
          type: "bar",
          label: "Expenses",
          data: [],
          backgroundColor: "rgba(244, 63, 94, 0.8)",
          borderRadius: 4,
          borderSkipped: false,
          order: 2
        },
        {
          type: "line",
          label: "Net cashflow",
          data: [],
          borderColor: NET_COLOR,
          backgroundColor: NET_COLOR,
          borderWidth: 2,
          tension: 0.3,
          pointRadius: 3,
          pointHoverRadius: 5,
          fill: false,
          order: 1
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: legendOptions(colors),
        tooltip: {
          callbacks: {
            label: context => `${context.dataset.label}: ${currency(context.raw)}`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: colors.text }
        },
        y: {
          beginAtZero: false,
          grid: { color: colors.grid },
          ticks: {
            color: colors.text,
            callback: value => `₱${Number(value).toLocaleString("en-PH")}`
          }
        }
      }
    }
  });
}

/**
 * Update the category doughnut.
 * @param {Array<{label: string, value: number, color: string}>} items
 */
export function updateCategoryChart(items = []) {
  if (!categoryChart) return;

  const prepared = items
    .filter(item => Number(item.value) > 0)
    .sort((a, b) => Number(b.value) - Number(a.value));

  categoryChart.data.labels = prepared.map(item => item.label);
  categoryChart.data.datasets[0].data = prepared.map(item => Number(item.value));
  categoryChart.data.datasets[0].backgroundColor = prepared.map(item => item.color || "#64748B");
  categoryChart.update();
}

/**
 * Update the daily cashflow chart.
 * @param {Array} entries - ledger entries for the month
 */
export function updateDailyChart(entries = []) {
  if (!dailyChart) return;

  const byDate = new Map();
  entries.forEach(entry => {
    if (!entry.date) return;
    const bucket = byDate.get(entry.date) || { income: 0, expense: 0 };
    const amount = Number(entry.amount) || 0;
    if (entry.type === "income") bucket.income += amount;
    else bucket.expense += amount;
    byDate.set(entry.date, bucket);
  });

  const dates = [...byDate.keys()].sort();
  dailyChart.data.labels = dates.map(dateKey => new Date(dateKey + "T00:00:00")
    .toLocaleDateString("en-PH", { day: "numeric", month: "short" }));
  dailyChart.data.datasets[0].data = dates.map(dateKey => Math.round(byDate.get(dateKey).income * 100) / 100);
  dailyChart.data.datasets[1].data = dates.map(dateKey => Math.round(byDate.get(dateKey).expense * 100) / 100);
  dailyChart.update();
}

/**
 * Update the 6-month cashflow trend.
 * @param {Array<{monthKey, totalIncome, totalExpense, netCashflow}>} summaries
 */
export function updateTrendChart(summaries = []) {
  if (!trendChart) return;

  trendChart.data.labels = summaries.map(summary => new Date(summary.monthKey + "-01")
    .toLocaleDateString("en-PH", { month: "short", year: "2-digit" }));
  trendChart.data.datasets[0].data = summaries.map(summary => Number(summary.totalIncome) || 0);
  trendChart.data.datasets[1].data = summaries.map(summary => Number(summary.totalExpense) || 0);
  trendChart.data.datasets[2].data = summaries.map(summary => Number(summary.netCashflow) || 0);
  trendChart.update();
}

/** Re-apply theme colors to existing charts */
export function refreshChartTheme() {
  const colors = getThemeColors();

  [dailyChart, trendChart].forEach(chart => {
    if (!chart) return;
    const scales = chart.options.scales;
    if (scales?.x?.ticks) scales.x.ticks.color = colors.text;
    if (scales?.y) {
      if (scales.y.ticks) scales.y.ticks.color = colors.text;
      if (scales.y.grid) scales.y.grid.color = colors.grid;
    }
    if (chart.options.plugins?.legend?.labels) {
      chart.options.plugins.legend.labels.color = colors.text;
    }
    chart.update("none");
  });
}

/** Destroy all charts (cleanup) */
export function destroyCharts() {
  [categoryChart, dailyChart, trendChart].forEach(chart => {
    if (chart) chart.destroy();
  });
  categoryChart = dailyChart = trendChart = null;
}
