import type { RoomState } from '../../../shared/src/index';
import type { Conn } from '../net/conn';
export function BoardGame({ onLeave }: { state: RoomState; conn: Conn; onLeave: () => void }) {
  return <div className="page center"><h2>Emlak Baronu yakında</h2><button className="btn" onClick={onLeave}>Geri</button></div>;
}
