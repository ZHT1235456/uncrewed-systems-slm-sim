import csv
from collections import defaultdict
from pathlib import Path

import matplotlib

matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent


def main():
    data = defaultdict(list)
    with (ROOT / 'experiments/survey-trajectories.csv').open(encoding='utf-8') as handle:
        for row in csv.DictReader(handle):
            data[row['controller'], row['platform']].append(row)

    figure, (map_ax, error_ax) = plt.subplots(1, 2, figsize=(11, 4.35), layout='constrained')
    colors = {'uav': '#177d70', 'usv': '#a56225'}
    for (controller, platform), rows in data.items():
        style = '--' if controller == 'lqr' else '-'
        label = f'{platform.upper()} · {controller.upper()}'
        east = [float(row['x']) for row in rows]
        north = [-float(row['z']) for row in rows]
        map_ax.plot(east, north, style, color=colors[platform], linewidth=1.3, label=label)
        map_ax.scatter(east[0], north[0], color=colors[platform], s=22, edgecolors='white', zorder=5)
        error_ax.plot([float(row['t']) for row in rows], [float(row['error']) for row in rows], style,
                      color=colors[platform], linewidth=1.25, label=label)
    for axis in (map_ax, error_ax):
        axis.grid(color='#dae4e7', linewidth=0.7)
        axis.spines[['top', 'right']].set_visible(False)
        axis.set_axisbelow(True)
        axis.tick_params(labelsize=9, color='#6d8188')
    map_ax.set(title='Simulated trajectories', xlabel='East (m)', ylabel='North (m)', aspect='equal')
    error_ax.set(title='Distance to reference segment', xlabel='Simulation time (s)', ylabel='Tracking error (m)')
    error_ax.legend(loc='upper right', fontsize=8, frameon=False, ncol=2)
    figure.suptitle('Joint bay survey · BAY-01 / seed 42 / A*', fontsize=13, fontweight='bold', color='#193743')
    figure.savefig(ROOT / 'experiments/survey-comparison.png', dpi=200, facecolor='white')


if __name__ == '__main__':
    main()
