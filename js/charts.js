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
          ticks: { maxTicksLimit: 15, autoSkip: true }
        },
        y: {
          beginAtZero: true,
          grid: { color: "rgba(0,0,0,0.05)" },
          ticks: {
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
        x: { grid: { display: false } },
        y: {
          beginAtZero: true,
          grid: { color: "rgba(0,0,0,0.05)" },
          ticks: {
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
  const colors = labels.map(cat => {
    const catId = CATEGORY_NAME_TO_ID[cat] || cat.toLowerCase().replace(/[^a-z]/g, "");
    return CATEGORY_COLORS[catId] || "#6C757D";
  });
  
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