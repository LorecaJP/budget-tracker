<script lang="ts">
  // 消すボタン。押し間違いで消えないように、2回押すと消える
  let { text = '消す', disabled = false, onclick }: { text?: string; disabled?: boolean; onclick: () => void } = $props()
  let at = $state(0)
  let timer = 0
  $effect(() => () => clearTimeout(timer))
  function press(e: MouseEvent) {
    if (!at) { at = e.timeStamp || 1; timer = window.setTimeout(() => at = 0, 4000) }
    else if (e.timeStamp - at > 350) { clearTimeout(timer); at = 0; onclick() }
  }
</script>

<button class="hm-del" class:sure={at > 0} {disabled} onclick={press}>{at ? '本当に消す' : text}</button>
