import {
  createCanvasAdapter,
  createSvgAdapter,
  type AdapterInit,
  type GraphicsAdapter,
  type Scene,
} from '@caelushq/ordinate/internal';

// The gallery can switch surfaces mid-animation. Keep the controller, host, editor,
// selection and zoom in place, and only mount the surface currently on display.
export function previewAdapter(host: HTMLElement) {
  let active = createCanvasAdapter();
  let init: AdapterInit;
  let frame: Scene | undefined;
  const adapter: GraphicsAdapter = {
    get measurer() {
      return active.measurer;
    },
    mount(container, options) {
      init = options;
      active.mount(container, init);
    },
    resize(width, height, devicePixelRatio = init.devicePixelRatio) {
      init = { ...init, width, height, devicePixelRatio };
      active.resize(width, height, devicePixelRatio);
    },
    render(scene) {
      active.render(scene);
      frame = scene;
    },
    hitTest: (x, y) => active.hitTest(x, y),
    toBlob: (request) => active.toBlob(request),
    dispose() {
      active.dispose();
      frame = undefined;
    },
  };

  return {
    adapter,
    show(renderer: AdapterInit['renderer']) {
      if (init.renderer === renderer) return;
      const next = renderer === 'svg' ? createSvgAdapter() : createCanvasAdapter();
      const options = { ...init, renderer };
      try {
        next.mount(host, options);
        if (frame) next.render(frame);
      } catch (error) {
        next.dispose();
        throw error;
      }
      active.dispose();
      active = next;
      init = options;
    },
  };
}
