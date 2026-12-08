import { useEffect, useState } from "react";

const query = "(hover: hover) and (pointer: fine)";

// True on devices with a real hover pointer (mouse, trackpad), false on touch.
export default function useCanHover() {
  const [canHover, setCanHover] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setCanHover(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);
  return canHover;
}
