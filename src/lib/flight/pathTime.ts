// A replay keeps extra position fixes near the target, so sample indices aren't seconds.
export function pathIndex(times: number[], seconds: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid] <= seconds) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function pathFraction(times: number[], index: number, seconds: number): number {
  if (index === times.length - 1 || seconds <= times[index]) return 0;
  return (seconds - times[index]) / (times[index + 1] - times[index]);
}
