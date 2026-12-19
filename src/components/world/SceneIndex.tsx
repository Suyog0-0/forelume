import { sceneIndex, useSceneIndex } from "./indexStore";

/**
 * What the view beside it shows, as a list: the same words its labels carry. Choosing a line takes the camera to the thing
 * itself, so the column is a way into the scene and not a caption next to it.
 */
export default function SceneIndex() {
  const { items, selected, pick } = useSceneIndex();
  if (!items.length) return null;
  return (
    <ul className="scene-index" aria-label="Shown in the 3D view" data-world-avoid="">
      {items.map((i, k) => (
        <li key={i.id} style={{ "--i": k } as React.CSSProperties}>
          <button type="button" className={`is-${i.kind}`} aria-pressed={selected === i.id} onClick={() => pick(sceneIndex.get().selected === i.id ? null : i.id)}>
            <span>{i.text}</span>{i.sub && <small>{i.sub}</small>}
          </button>
        </li>
      ))}
    </ul>
  );
}
