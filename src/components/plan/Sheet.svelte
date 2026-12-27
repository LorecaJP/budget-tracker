<script lang="ts">
  // 下から出る画面（共通）。開いている間、後ろは動かさない
  import { onMount, type Snippet } from 'svelte'
  import './hm.css'
  let { title = '', onclose, onback, children }: { title?: string; onclose: () => void; onback?: () => void; children: Snippet } = $props()
  let dlg: HTMLDialogElement
  onMount(() => {
    dlg.showModal(); document.body.classList.add('modal-open')
    const stop = (e: TouchEvent) => { if (e.target === dlg) e.preventDefault() }
    document.addEventListener('touchmove', stop, { passive: false })
    return () => { document.removeEventListener('touchmove', stop); document.body.classList.remove('modal-open') }
  })
</script>

<dialog class="hm hm-dlg" bind:this={dlg} {onclose} onclick={e => { if (e.target === dlg && e.clientY < dlg.getBoundingClientRect().top) dlg.close() }}>
  <!-- svelte-ignore a11y_autofocus -->
  <div class="hm-top"><button onclick={() => onback ? onback() : dlg.close()}>{onback ? '戻る' : '閉じる'}</button><b>{title}</b><span></span></div>
  {@render children()}
</dialog>
