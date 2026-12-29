// Looks again just after midnight. At most a minute apart, because a sleeping device or a changed clock makes longer waits late.
export function untilNextLook(now) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.min(60000, midnight - now + 50);
}
export function eachNewDay(look) {
  setTimeout(() => {
    look();
    eachNewDay(look);
  }, untilNextLook(new Date()));
}
