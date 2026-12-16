import { View } from "@pocketjs/framework/components";

const DOTS = 36;
const RING_R = 222;
const DOT_POS = Array.from({ length: DOTS }, (_, i) => {
  const deg = (i * 360) / DOTS;
  const rad = (deg * Math.PI) / 180;
  return {
    i,
    deg,
    x: 233 + Math.sin(rad) * RING_R,
    y: 233 - Math.cos(rad) * RING_R,
  };
});

/**
 * High-speed circular watch bezel rendered with 36 lightweight dots along R=222.
 * Avoids full-screen software arc SDF scanlines so ESP32-S3 runs at ~20-30 FPS.
 */
export function BezelRing(props: {
  dotColor: (deg: number, index: number) => string | null;
  dotSize?: (deg: number, index: number) => number;
}) {
  return (
    <View class="absolute w-full h-full" style={{ hitPass: 1 }}>
      {DOT_POS.map((d) => {
        const size = () => props.dotSize?.(d.deg, d.i) ?? (d.i % 3 === 0 ? 8 : 6);
        const color = () => props.dotColor(d.deg, d.i);
        return (
          <View
            class="absolute"
            style={{
              insetL: Math.round(d.x - size() / 2),
              insetT: Math.round(d.y - size() / 2),
              width: size(),
              height: size(),
              radius: Math.floor(size() / 2),
              bgColor: color() ?? "#00000000",
              display: color() ? 0 : 1,
              hitPass: 1,
            }}
          />
        );
      })}
    </View>
  );
}

/** Single glowing marker orb positioned anywhere on the R=222 circular bezel. */
export function BezelPip(props: { deg: () => number; color: () => string; size?: number }) {
  const s = props.size ?? 14;
  const pos = () => {
    const rad = (props.deg() * Math.PI) / 180;
    return {
      x: Math.round(233 + Math.sin(rad) * RING_R - s / 2),
      y: Math.round(233 - Math.cos(rad) * RING_R - s / 2),
    };
  };
  return (
    <View
      class="absolute"
      style={{
        insetL: pos().x,
        insetT: pos().y,
        width: s,
        height: s,
        radius: Math.floor(s / 2),
        bgColor: props.color(),
        hitPass: 1,
      }}
    />
  );
}
