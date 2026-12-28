import { beforeAll, expect, test, vi } from 'vitest';
import { Pace } from '../src/net/pace';
import { initPhysics } from '../src/sim/race';
import { gap, HOME, place, racing } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

/** Hears a delay that depends on how often this sends, for so many seconds, and says how often it sent in each of them. */
function live(pace: Pace, seconds: number, delay: (every: number, second: number) => number, from = 0): number[] {
  return Array.from({ length: seconds }, (_, i) => {
    for (let ms = 0; ms < 1000; ms += 50) pace.hear(delay(pace.every, i), (from + i) * 1000 + ms);
    return pace.every;
  });
}

test('a good network soon gets 60 messages a second, and keeps them', () => {
  const all = live(new Pace(), 60, () => 8);
  expect(all[0]).toBe(2);
  expect(all.slice(6).every((n) => n === 1)).toBe(true);
});

test('a network that is too slow for that gets fewer, and is tried less and less often', () => {
  const all = live(new Pace(), 600, (every) => (every === 1 ? 250 : 15));
  expect(all.filter((n) => n === 1).length).toBeLessThan(30);
  expect(all).not.toContain(4);
  const tries = all.flatMap((n, i) => (n === 1 && all[i - 1] !== 1 ? [i] : []));
  expect(tries.length).toBeGreaterThan(3);
  expect(tries[3] - tries[2]).toBeGreaterThan((tries[1] - tries[0]) * 2);
});

test('a very slow network gets 15, and a short break in the Wi-Fi changes nothing', () => {
  const all = live(new Pace(), 100, (every, i) => (i && every < 4 ? 300 : 40));
  expect(all).not.toContain(1);
  expect(all.filter((n) => n === 4).length).toBeGreaterThan(80);
  expect(live(new Pace(), 60, (_, i) => (i % 10 === 9 ? 200 : 10)).slice(8).every((n) => n === 1)).toBe(true);
});

test('in a race on a good network everybody hears 60 times a second where the others are, and answers as often', () => {
  const { net, friends: [a, b] } = racing([HOME, HOME]);
  net.run(10);
  const [socket] = a.sockets;
  const { onmessage } = socket;
  let heard = 0;
  socket.onmessage = (e) => {
    if (typeof e.data !== 'string') heard++;
    onmessage(e);
  };
  const said = vi.spyOn(socket, 'send');
  const off: number[] = [];
  net.run(5, () => off.push(gap(place(b, 0), place(a, 0))));
  expect(heard / 5).toBeGreaterThan(55);
  expect(said.mock.calls.length / 5).toBeGreaterThan(45);
  expect(said.mock.calls.length / 5).toBeLessThan(65);
  expect(off.sort((x, y) => x - y)[Math.floor(off.length * 0.95)]).toBeLessThan(1.5);
});
