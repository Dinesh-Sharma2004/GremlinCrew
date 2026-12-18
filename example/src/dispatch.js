// Orders at exactly the cutoff must be dispatched on the next shift.
export default function dispatch(hour) {
  return hour < 17 ? 'today' : 'tomorrow';
}
