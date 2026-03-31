/**
 * ChartService - Manages Chart.js initialization, rendering, and updates.
 * Unifies lookup and comparison charts into a single service.
 */
class ChartService {
  static eloChart = null;

  /**
   * Renders the ELO evolution chart for a single player (Lookup).
   */
  static renderLookupChart(progression) {
    const chartSection = document.getElementById('chart-section');
    if (!progression || progression.length < 2) {
      if (chartSection) chartSection.style.display = 'none';
      return;
    }
    if (chartSection) chartSection.style.display = 'block';

    const canvas = document.getElementById('elo-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    if (this.eloChart) this.eloChart.destroy();

    const gradient = ctx.createLinearGradient(0, 0, 0, 300);
    gradient.addColorStop(0, 'rgba(168, 85, 247, 0.25)');
    gradient.addColorStop(1, 'rgba(168, 85, 247, 0)');

    const chartData = [
      { x: 0, y: progression[0].elo, label: 'Session Start', kills: 0, delta: 0 }
    ];

    progression.forEach(h => {
      chartData.push({
        x: h.matchCount || 0,
        y: h.elo,
        label: h.label,
        kills: h.kills,
        delta: h.delta
      });
    });

    const maxMatch = chartData[chartData.length - 1].x;

    this.eloChart = new Chart(ctx, {
      type: 'line',
      plugins: [{
        id: 'customAnnotations',
        afterDraw: (chart) => {
          const { ctx, scales: { y } } = chart;
          ctx.save();
          if (chart.tooltip?._active?.length) {
            const activePoint = chart.tooltip._active[0];
            const xPos = activePoint.element.x;
            ctx.beginPath();
            ctx.setLineDash([5, 5]);
            ctx.moveTo(xPos, y.top);
            ctx.lineTo(xPos, y.bottom);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.3)';
            ctx.stroke();
            ctx.restore();
          }
        }
      }],
      data: {
        datasets: [{
          label: ' ELO Evolution',
          data: chartData,
          borderColor: '#a855f7',
          borderWidth: 3.5,
          backgroundColor: gradient,
          fill: true,
          tension: 0.35,
          pointBackgroundColor: '#a855f7',
          pointBorderColor: '#fff',
          pointBorderWidth: 1.5,
          pointRadius: 0,
          pointHoverRadius: 6,
          pointHitRadius: 15
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 20, bottom: 30 } },
        interaction: { mode: 'nearest', intersect: false, axis: 'x' },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(17, 24, 39, 0.95)',
            borderColor: 'rgba(168, 85, 247, 0.4)',
            borderWidth: 1,
            padding: 12,
            usePointStyle: true,
            titleFont: { family: 'Outfit', size: 13, weight: 700 },
            bodyFont: { family: 'Outfit', size: 12 },
            callbacks: {
              title: (items) => {
                const p = items[0].raw;
                const datePart = (p.label && p.label.includes(' • ')) ? p.label.split(' • ')[0] : '';
                if (p.delta > 1) {
                  const start = p.x - p.delta + 1;
                  return `${datePart} • Matches #${start} - #${p.x}`;
                }
                return p.x === 0 ? 'Session Start' : `${datePart} • Match #${p.x}`;
              },
              label: (context) => {
                const item = context.raw;
                let statLabel = `ELO: ${context.parsed.y.toLocaleString()}`;
                if (item.kills != null && item.kills > 0) {
                  statLabel += ` • Kills: ${item.kills}`;
                }
                return statLabel;
              }
            }
          }
        },
        scales: {
          y: {
            title: { display: true, text: 'ELO Score', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
            grid: { color: 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: '#94a3b8' }
          },
          x: {
            type: 'linear',
            max: maxMatch,
            title: { display: true, text: 'Cumulative Matches', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
            grid: { display: false },
            ticks: {
              color: '#94a3b8',
              stepSize: 5,
              precision: 0,
              callback: function (v) { return (v % 5 === 0) ? v : null; }
            }
          }
        }
      }
    });
  }

  /**
   * Renders the comparison chart for multiple players.
   */
  static renderCompareChart(playersData) {
    const chartSection = document.getElementById('chart-section');
    const validPlayers = playersData.filter(p => p.todayProg && p.todayProg.length > 0);
    if (validPlayers.length === 0) {
      if (chartSection) chartSection.style.display = 'none';
      return;
    }

    if (chartSection) chartSection.style.display = 'block';
    const colors = CONFIG.CHART.COLORS;

    const canvas = document.getElementById('elo-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    if (this.eloChart) this.eloChart.destroy();

    const datasets = validPlayers.map((p, i) => ({
      label: '  ' + p.username,
      data: p.todayProg,
      borderColor: colors[i % colors.length],
      borderWidth: 3,
      backgroundColor: colors[i % colors.length] + '12',
      fill: false,
      tension: 0,
      pointBackgroundColor: colors[i % colors.length],
      pointBorderColor: '#fff',
      pointBorderWidth: 1.5,
      pointHoverRadius: 6,
      pointRadius: 0,
      pointHitRadius: 25
    }));

    const targetDay = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
    const titleEl = document.querySelector('.chart-title');
    if (titleEl) titleEl.textContent = `Today's Session Evolution • ${targetDay}`;

    this.eloChart = new Chart(ctx, {
      type: 'line',
      data: { datasets },
      plugins: [{
        id: 'verticalLine',
        afterDraw: (chart) => {
          if (chart.tooltip?._active?.length) {
            const { ctx, scales: { y } } = chart;
            const activePoint = chart.tooltip._active[0];
            const xPos = activePoint.element.x;
            ctx.save();
            ctx.beginPath();
            ctx.setLineDash([5, 5]);
            ctx.moveTo(xPos, y.top);
            ctx.lineTo(xPos, y.bottom);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.3)';
            ctx.stroke();
            ctx.restore();
          }
        }
      }],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 20, bottom: 20 } },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            display: true,
            position: 'bottom',
            labels: {
              padding: CONFIG.CHART.LEGEND_PADDING,
              color: '#94a3b8',
              usePointStyle: true,
              pointStyle: 'circle',
              boxWidth: CONFIG.CHART.MARKER_SIZE,
              boxHeight: CONFIG.CHART.MARKER_SIZE,
              font: { family: 'Outfit', size: 14, weight: 700 }
            }
          },
          tooltip: {
            backgroundColor: 'rgba(17, 24, 39, 0.95)',
            borderColor: 'rgba(168, 85, 247, 0.4)',
            borderWidth: 1,
            padding: 12,
            usePointStyle: true,
            callbacks: {
              title: (context) => `Match Record #${context[0].parsed.x}`,
              label: (context) => {
                const item = context.raw;
                if (!item) return '';
                const val = context.parsed.y;
                const name = context.dataset.label.trim();
                return ` ${name}  •  ${val > 0 ? '+' : ''}${val} ELO`;
              }
            }
          },
        },
        scales: {
          y: {
            title: { display: true, text: 'ELO Score', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
            grid: { color: 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: '#94a3b8' }
          },
          x: {
            type: 'linear',
            grid: { display: false },
            title: { display: true, text: 'Cumulative Matches', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
            ticks: { color: '#94a3b8', stepSize: 1, precision: 0 }
          }
        }
      }
    });
  }
}

// RESTORATION BRIDGE
window.renderChart = (prog) => ChartService.renderLookupChart(prog);
window.renderCompareChart = (data) => ChartService.renderCompareChart(data);
window.getEloChart = () => ChartService.eloChart;
window.ChartService = ChartService;
