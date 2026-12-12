// 播放顺序与设置页的说明一致。
const IDLE_ACTIONS = ['sad', 'prayer', 'heart', 'white-eyes', 'spiral-eyes', 'omurice'];
const BLINKS_PER_ACTION = 3;

// 只数自然眨眼，用户打断时重新计数，下一次继续轮到的动作。
export class IdleActionCycle {
  blinks = 0;
  nextIndex = 0;

  // 先判断是否需要停顿，不提前更改序号。
  get dueOnNextBlink() {
    return this.blinks + 1 === BLINKS_PER_ACTION;
  }

  // 用户打断时只清空本轮计数。
  resetInterval() {
    this.blinks = 0;
  }

  // 关闭循环或换下白衣后再开启时从第一项开始。
  restart() {
    this.resetInterval();
    this.nextIndex = 0;
  }

  // 眨眼达到阈值后返回本轮动作，再推进序号。
  afterBlink() {
    if (++this.blinks < BLINKS_PER_ACTION) return null;
    this.resetInterval();
    const name = IDLE_ACTIONS[this.nextIndex];
    this.nextIndex = (this.nextIndex + 1) % IDLE_ACTIONS.length;
    return name;
  }
}
