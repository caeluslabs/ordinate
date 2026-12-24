import { describe, expect, it } from 'vitest';
import { renderToSVG } from '../../entries/server.js';
import { normalizeOptions } from '../../normalize/normalize.js';

describe('gantt series', () => {
  const tasks = [
    {
      id: 't1',
      name: 'Discovery',
      start: '2026-01-01',
      end: '2026-01-12',
      progress: 1,
      group: 'Plan',
    },
    {
      id: 't2',
      name: 'Build',
      start: '2026-01-12',
      end: '2026-02-04',
      progress: 0.6,
      group: 'Dev',
      dependsOn: ['t1'],
    },
    {
      id: 'm1',
      name: 'Launch',
      start: '2026-02-04',
      end: '2026-02-04',
      group: 'Dev',
      dependsOn: ['t2'],
    },
  ];

  it('renders top header, task bars, progress labels, milestone date, arrowheads, and group legend', () => {
    const svg = renderToSVG(
      {
        type: 'gantt',
        data: tasks,
        style: { progressColor: '#1d4ed8', dependencyColor: '#64748b' },
      },
      { width: 560, height: 260 },
    );
    expect(svg).toContain('>Task</text>');
    expect(svg).toContain('Discovery');
    expect(svg).toContain('Launch');
    expect(svg).toContain('100%');
    expect(svg).toContain('60%');
    expect(svg).toContain('Feb 4');
    expect(svg).toContain('Plan');
    expect(svg).toContain('Dev');
    expect(svg).toContain('#1d4ed8');
    expect(svg).toContain('#64748b');
    expect(svg).toMatch(/d="M [^"]+ L [^"]+ L [^"]+ Z"[^>]*fill="#64748b"/);
  });

  it('assigns distinct sequential palette colors to ungrouped tasks without cluttering legend', () => {
    const svg = renderToSVG(
      {
        type: 'gantt',
        palette: ['#111111', '#222222', '#333333'],
        data: [
          { id: 'a', name: 'Alpha', start: '2026-01-01', end: '2026-01-10', progress: 0.5 },
          { id: 'b', name: 'Beta', start: '2026-01-10', end: '2026-01-20', progress: 0.8 },
          { id: 'c', name: 'Gamma', start: '2026-01-20', end: '2026-01-28' },
        ],
      },
      { width: 560, height: 220 },
    );
    expect(svg).toContain('fill="#111111"');
    expect(svg).toContain('fill="#222222"');
    expect(svg).toContain('fill="#333333"');
    expect(svg).not.toContain('width="10" height="10"');
  });

  it('rejects duplicate ids, start > end, self-dependencies, and unknown dependencies', () => {
    expect(() => normalizeOptions({ type: 'gantt', data: tasks, axes: {} })).toThrow(/axes/);
    expect(() => normalizeOptions({ type: 'gantt', data: [tasks[0], { ...tasks[0] }] })).toThrow(
      /Duplicate task id/,
    );
    expect(() =>
      normalizeOptions({
        type: 'gantt',
        data: [{ id: 'a', name: 'Bad', start: '2026-02-01', end: '2026-01-01' }],
      }),
    ).toThrow(/start must be <= end/);
    expect(() =>
      normalizeOptions({
        type: 'gantt',
        data: [{ id: 'a', name: 'Self', start: '2026-01-01', end: '2026-01-02', dependsOn: ['a'] }],
      }),
    ).toThrow(/depend on itself/);
    expect(() =>
      normalizeOptions({
        type: 'gantt',
        data: [{ id: 'a', name: 'Miss', start: '2026-01-01', end: '2026-01-02', dependsOn: ['z'] }],
      }),
    ).toThrow(/Unknown dependency/);
  });
});
