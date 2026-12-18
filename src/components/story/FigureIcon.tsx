import { symbols, type SymbolName } from "../../lib/gap/symbols";

type Props = { name: SymbolName; size?: number; x?: number; y?: number; className?: string };
export default function FigureIcon({name,size=20,x,y,className}:Props) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" x={x} y={y}
    width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.85"
    strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d={symbols[name]} />
  </svg>;
}
