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

  it('renders task bars, progress overlay, diamond milestone, and dependency arrows', () => {
    const svg = renderToSVG(
      {
        type: 'gantt',
        data: tasks,
        style: { progressColor: '#1d4ed8', dependencyColor: '#64748b' },
      },
      { width: 560, height: 240 },
    );
    expect(svg).toContain('Discovery');
    expect(svg).toContain('Launch');
    expect(svg).toContain('#1d4ed8');
    expect(svg).toContain('#64748b');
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
