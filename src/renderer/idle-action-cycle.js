const IDLE_ACTIONS = ['sad', 'prayer', 'heart', 'white-eyes', 'spiral-eyes', 'omurice'];
const BLINKS_PER_ACTION = 3;

// 只数自然眨眼，用户打断时重新计数，下一次继续轮到的动作。
export class IdleActionCycle {
  blinks = 0;
  nextIndex = 0;

  get dueOnNextBlink() {
    return this.blinks + 1 === BLINKS_PER_ACTION;
  }

  resetInterval() {
    this.blinks = 0;
  }

  restart() {
    this.resetInterval();
    this.nextIndex = 0;
  }

  afterBlink() {
    if (++this.blinks < BLINKS_PER_ACTION) return null;
    this.resetInterval();
    const name = IDLE_ACTIONS[this.nextIndex];
    this.nextIndex = (this.nextIndex + 1) % IDLE_ACTIONS.length;
    return name;
  }
}
