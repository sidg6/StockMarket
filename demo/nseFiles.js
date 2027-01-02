// Small made-up copies of the NSE files the margin tests add, and a way to zip them.
import { deflateRawSync } from 'node:zlib';

export const MTF = `Summary,,,
Total outstanding at the beginning of the day,,,"1,000.00"
Fresh exposure taken during the day,,,250.00
Exposure liquidated during the day,,,100.00
Net total outstanding at the end of the day,,,1150.00
,,,
Symbol,Name,Qty Fin by all the members(No.of Shares),Amt Fin by all the members(Rs. In Lakhs)
DEMOAUTO,Demo Auto Ltd,1200000,900.00
M&M,Mahindra & Mahindra Ltd,"5,000",250.00
`;

export const MCAP = `Trade Date,Symbol,Series,Security Name,Category,Last Trade Date,Face Value (Rs.),Issue Size,Close Price/Paid up value (Rs.),Market Cap (Rs.)
30 Dec 2026,DEMOAUTO,EQ,DEMO AUTO LIMITED,Listed,30 Dec 2026,10,24000000,750.00,18000000000
30 Dec 2026,DEMOAUTO,N1,DEMO AUTO BOND,Listed,30 Dec 2026,1000,500,1000.00,500000
30 Dec 2026,DEMOBANK,BE,DEMO BANK LIMITED,Listed,30 Dec 2026,10,5000000,100.00,500000000
`;

/** A zip file holding these names and texts. */
export function zip(files) {
  const bodies = [];
  const list = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const title = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(offset, 42);
    bodies.push(local, title, packed);
    list.push(entry, title);
    offset += local.length + title.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...bodies, directory, end]);
}
