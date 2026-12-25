import { Button } from "@blueprintjs/core";
import { TOOLS } from "./catalog";
import { ToolIcon } from "./icons";
import { Tip } from "./Tip";
import { useToolbar } from "./useToolbar";

export function DrawingBar({
  tool,
  magnet,
  hidden,
  count,
  onTool,
  onMagnet,
  onHidden,
  onClear,
}: {
  tool: string | null;
  magnet: boolean;
  hidden: boolean;
  count: number;
  onTool: (name: string) => void;
  onMagnet: () => void;
  onHidden: () => void;
  onClear: () => void;
}) {
  const bar = useToolbar("vertical");
  return (
    <div
      className="chart-tools"
      role="toolbar"
      aria-label="Price line tools"
      aria-orientation="vertical"
      ref={bar.ref}
      onKeyDown={bar.onKeyDown}
      onFocus={bar.onFocus}
    >
      <div className="chart-tools-group">
        {TOOLS.map((item) => (
          <Tip
            key={item.name}
            label={item.label}
            about={item.about}
            combo={item.hotkey}
            placement="right"
          >
            <Button
              minimal
              active={tool === item.name}
              aria-label={item.label}
              aria-pressed={tool === item.name}
              icon={<ToolIcon name={item.name} />}
              onClick={() => onTool(item.name)}
            />
          </Tip>
        ))}
      </div>
      <div className="chart-tools-group">
        <Tip
          label="Magnet"
          about="Snaps horizontal price lines to the nearest bar open, high, low, or close."
          combo="alt+m"
          placement="right"
        >
          <Button
            minimal
            active={magnet}
            aria-label="Magnet"
            aria-pressed={magnet}
            icon={<ToolIcon name="magnet" />}
            onClick={onMagnet}
          />
        </Tip>
        <Tip
          label={hidden ? "Show price lines" : "Hide price lines"}
          about="Hides saved horizontal price lines on this chart without deleting them."
          placement="right"
        >
          <Button
            minimal
            active={hidden}
            aria-label={hidden ? "Show price lines" : "Hide price lines"}
            aria-pressed={hidden}
            icon={hidden ? "eye-off" : "eye-open"}
            disabled={!count}
            onClick={onHidden}
          />
        </Tip>
        <Tip
          label="Remove price lines"
          about="Deletes all saved horizontal price lines on this symbol."
          placement="right"
        >
          <Button
            minimal
            aria-label="Remove price lines"
            icon="trash"
            disabled={!count}
            onClick={onClear}
          />
        </Tip>
      </div>
    </div>
  );
}
