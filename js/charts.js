/**
 * Charts Module
 * Chart.js initialization and dynamic updates for expense visualizations
 */

import { CATEGORY_COLORS, CATEGORIES } from "./constants.js";

// Map category name -> id for color lookup
const CATEGORY_NAME_TO_ID = Object.fromEntries(CATEGORIES.map(c => [c.name, c.id]));

let categoryChart = null;
let dailyChart = null;
let trendChart = null;

/**
 * Resolve a stored category value (id or legacy name) to a color-map key
 */
function resolveCategoryId(key) {
  if (CATEGORY_COLORS[key]) return key;
  if (CATEGORY_NAME_TO_ID[key]) return CATEGORY_NAME_TO_ID[key];
  return String(key || "").toLowerCase().replace(/[^a-z]/g, "");
}

/**
 * Theme-aware chart colors (tailwind slate palette)
 */
function getThemeColors() {
  const isDark = document.documentElement.classList.contains("dark");
  return {
    text: isDark ? "#94a3b8" : "#64748b",
    grid: isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(15, 23, 42, 0.06)"
  };
}

/**
 * Initialize all charts (guards against duplicate initialization)
 */
export function initCharts() {
  // Guard: if charts already exist, skip initialization
  if (categoryChart && dailyChart && trendChart) {
    return;
  }
  initCategoryChart();
  initDailyChart();
  initTrendChart();
}

/**
 * Initialize category donut chart
 */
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
      cutout: "65%",
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            label: (context) => {
              const label = context.label || "";
              const value = context.raw || 0;
              const total = context.dataset.data.reduce((a, b) => a + b, 0);
              const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : 0;
              return `${label}: ₱${value.toLocaleString("en-PH", { minimumFractionDigits: 2 })} (${percentage}%)`;
            }
          }
        }
      }
    }
  });
}

/**
 * Initialize daily spending bar chart
 */
function initDailyChart() {
  const ctx = document.getElementById("dailyChart");
  if (!ctx) return;
  const colors = getThemeColors();

  dailyChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: [],
      datasets: [{
        label: "Daily Spending",
        data: [],
        backgroundColor: "rgba(67, 156, 209, 0.8)",
        borderColor: "rgb(67, 156, 209)",
        borderWidth: 1,
        borderRadius: 4,
        borderSkipped: false
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => `₱${context.raw.toLocaleString("en-PH", { minimumFractionDigits: 2 })}`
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
            callback: (value) => `₱${value.toLocaleString("en-PH")}`
          }
        }
      }
    }
  });
}

/**
 * Initialize 6-month trend line chart
 */
function initTrendChart() {
  const ctx = document.getElementById("trendChart");
  if (!ctx) return;
  const colors = getThemeColors();

  trendChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: [],
      datasets: [{
        label: "Monthly Total",
        data: [],
        fill: true,
        backgroundColor: "rgba(67, 156, 209, 0.1)",
        borderColor: "rgb(67, 156, 209)",
        borderWidth: 2,
        tension: 0.3,
        pointRadius: 4,
        pointHoverRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => `₱${context.raw.toLocaleString("en-PH", { minimumFractionDigits: 2 })}`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: colors.text }
        },
        y: {
          beginAtZero: true,
          grid: { color: colors.grid },
          ticks: {
            color: colors.text,
            callback: (value) => `₱${value.toLocaleString("en-PH")}`
          }
        }
      }
    }
  });
}

/**
 * Update category chart with new data
 * @param {Object} byCategory - Map of category -> total
 */
export function updateCategoryChart(byCategory) {
  if (!categoryChart) return;

  const entries = Object.entries(byCategory || {}).sort((a, b) => b[1] - a[1]);
  const labels = entries.map(([cat]) => cat);
  const data = entries.map(([, val]) => val);
  const colors = labels.map(cat => CATEGORY_COLORS[resolveCategoryId(cat)] || "#6C757D");

  categoryChart.data.labels = labels;
  categoryChart.data.datasets[0].data = data;
  categoryChart.data.datasets[0].backgroundColor = colors;
  categoryChart.update();
}

/**
 * Update daily chart with new data
 * @param {Array} expenses - Array of expense objects
 */
export function updateDailyChart(expenses) {
  if (!dailyChart) return;

  // Group by date
  const dailyTotals = {};
  expenses.forEach(exp => {
    const date = exp.date;
    dailyTotals[date] = (dailyTotals[date] || 0) + exp.amount;
  });

  // Sort by date
  const sortedDates = Object.keys(dailyTotals).sort();
  const labels = sortedDates.map(d => {
    const date = new Date(d + "T00:00:00");
    return date.toLocaleDateString("en-PH", { day: "numeric", month: "short" });
  });
  const data = sortedDates.map(d => dailyTotals[d]);

  dailyChart.data.labels = labels;
  dailyChart.data.datasets[0].data = data;
  dailyChart.update();
}

/**
 * Update trend chart with 6-month data
 * @param {Array} summaries - Array of { monthKey, totalSpent }
 */
export function updateTrendChart(summaries) {
  if (!trendChart) return;

  const labels = summaries.map(s => {
    const date = new Date(s.monthKey + "-01");
    return date.toLocaleDateString("en-PH", { month: "short", year: "2-digit" });
  });
  const data = summaries.map(s => s.totalSpent);

  trendChart.data.labels = labels;
  trendChart.data.datasets[0].data = data;
  trendChart.update();
}

/**
 * Re-apply theme colors (ticks/grid) to existing charts
 */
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
    chart.update("none");
  });
}

/**
 * Destroy all charts (cleanup)
 */
export function destroyCharts() {
  [categoryChart, dailyChart, trendChart].forEach(chart => {
    if (chart) {
      chart.destroy();
    }
  });
  categoryChart = dailyChart = trendChart = null;
}
