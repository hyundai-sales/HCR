import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHmpTextPages, normalizePdfText, fingerprintHmpPdfFile, createLocalFileRangeTransport, HMP_HASH_CHUNK_BYTES, HMP_MAX_PDF_BYTES } from '../hmp-pdfjs-import.js';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

function item(str,x,y,width=Math.max(18,str.length*5.2),height=8){
  return {str,width,height,transform:[1,0,0,1,x,y]};
}

function venueFixture(){
  const values=[];
  const columns=[
    {variant:'1.6 GLS 6AT',x:550},
    {variant:'1.6 GL 6AT',x:700},
    {variant:'1.6 GL 6MT',x:850}
  ];
  const addLine=(y,cells)=>cells.forEach(([text,x,width])=>values.push(item(text,x,y,width)));
  addLine(700,[['Variant',30,42],...columns.map(c=>[c.variant,c.x,c.variant.length*5.4])]);
  addLine(680,[['DIMENSION',30,90]]);
  addLine(660,[['Overall (LxWxH)',30,100],['mm',450,14],['4,040 x 1,770 x 1,565',650,166]]);
  addLine(640,[['Wheelbase',30,65],['mm',450,14],['2,520',565,36],['2,520',715,36],['2,520',865,36]]);
  addLine(620,[['Ground Clearance',30,100],['mm',450,14],['170',565,24],['170',715,24],['170',865,24]]);
  addLine(600,[['ENGINE & TRANSMISSION',30,160]]);
  addLine(580,[['Type',30,28],['1.6 Gasoline Engine',565,115],['1.6 Gasoline Engine',715,115],['1.6 Gasoline Engine',865,115]]);
  addLine(560,[['Displacement',30,80],['cc',450,14],['1,591',565,40],['1,591',715,40],['1,591',865,40]]);
  addLine(540,[['Maximum Output',30,94],['PS/rpm',430,34],['123/6,300',560,60],['123/6,300',710,60],['123/6,300',860,60]]);
  addLine(520,[['Maximum Torque',30,94],['Nm/rpm',430,34],['150.7/4,850',555,66],['150.7/4,850',705,66],['150.7/4,850',855,66]]);
  addLine(500,[['Transmission',30,80],['6-Speed AT',565,62],['6-Speed AT',715,62],['6-Speed MT',865,62]]);
  addLine(480,[['STEERING',30,80]]);
  addLine(460,[['Steering Type',30,86],['Motor-Driven Power Steering',515,130],['Motor-Driven Power Steering',662,130],['Motor-Driven Power Steering',812,130]]);
  addLine(440,[['Adjustment',30,60],['Tilt & Telescopic',565,100],['Tilt & Telescopic',715,100],['Tilt',865,25]]);
  addLine(420,[['Material',30,50],['Leather',565,40],['Polyurethane',715,75],['Polyurethane',865,75]]);
  addLine(400,[['CHASSIS',30,80]]);
  addLine(380,[['Suspension (Front/Rear)',30,130],['MacPherson / Torsion',520,120],['MacPherson / Torsion',670,120],['MacPherson / Torsion',820,120]]);
  addLine(360,[['Brakes (Front/Rear)',30,105],['Disc / Disc',565,65],['Disc / Disc',715,65],['Disc / Drum',865,65]]);
  addLine(340,[['Wheels (Tires)',30,80],['17 Alloy / 205/55R17',555,125],['15 Alloy / 185/65R15',705,125],['15 Steel / 185/65R15',855,125]]);
  addLine(320,[['INTERIOR & CONVENIENCE',30,180]]);
  addLine(300,[['Seats',30,35],['Material',230,55],['Fabric',565,40],['Fabric',715,40],['Fabric',865,40]]);
  addLine(280,[['Driver',230,45],['6-Way Manual Adjust',565,105],['6-Way Manual Adjust',715,105],['6-Way Manual Adjust',865,105]]);
  addLine(260,[['Passenger',230,65],['4-Way Manual Adjust',565,105],['4-Way Manual Adjust',715,105],['4-Way Manual Adjust',865,105]]);
  addLine(240,[['Rear',230,35],['6:4 Split (Folding)',565,90],['6:4 Split (Folding)',715,90],['6:4 Split (Folding)',865,90]]);
  return values;
}

test('normalizes trim labels consistently',()=>{
  assert.equal(normalizePdfText('1.5T N Line 7DCT'),'15TNLINE7DCT');
  assert.equal(normalizePdfText('EV Calligraphy AWD Long Range'),'EVCALLIGRAPHYAWDLONGRANGE');
});

test('extracts a multi-trim VENUE-style table and shares only a visibly wide merged value',()=>{
  const result=analyzeHmpTextPages('VENUE',[{pageNumber:1,items:venueFixture()}],{
    sourcePdfName:'HMP-VENUE.pdf',sourcePdfUrl:'https://www.hyundai.com/content/dam/hyundai/ph/en/data/marketing/brochure/product/venue/HYUNDAI-VENUE.pdf',
    sourcePdfSha256:'a'.repeat(64),sourcePdfSize:12000,pdfPages:1
  });
  assert.equal(result.trims.length,3);
  const mt=result.trims.find(trim=>trim.sourceVariant==='1.6 GL 6MT');
  assert.ok(mt);
  const map=Object.fromEntries(mt.rows.map(row=>[row.specification,row.value]));
  assert.equal(map['Overall LxWxH'],'4,040 x 1,770 x 1,565');
  assert.equal(map.Wheelbase,'2,520');
  assert.equal(map.Transmission,'6-Speed MT');
  assert.equal(map['Suspension Front/Rear'],'MacPherson / Torsion');
  assert.equal(map['Steering Type'],'Motor-Driven Power Steering');
  assert.equal(map['Seats Material'],'Fabric');
  assert.equal(map['Seats Driver'],'6-Way Manual Adjust');
  assert.equal(map['Seats Passenger'],'4-Way Manual Adjust');
  assert.equal(map['Seats Rear'],'6:4 Split (Folding)');
  for(const category of ['Dimensions','Engine','Steering','Chassis'])assert.ok(mt.rows.some(row=>row.category===category));
  assert.equal(result.sourcePdfSha256,'a'.repeat(64));
});

test('rejects a short central value when PDF text positions cannot distinguish a merged cell from one trim cell',()=>{
  const values=venueFixture();
  values.push(item('Central Door Lock',30,220,100));
  values.push(item('With',712,220,30));
  assert.throws(
    ()=>analyzeHmpTextPages('VENUE',[{pageNumber:1,items:values}]),
    /multiple plausible trim-column spans/
  );
});

test('rejects image-only or incomplete PDFs',()=>{
  assert.throws(
    ()=>analyzeHmpTextPages('VENUE',[{pageNumber:1,items:[item('Only a paragraph',30,700)]}]),
    /not contain enough selectable text/
  );
});

test('extracts a single-variant IONIQ 9 table without misclassifying units as values',()=>{
  const values=[];
  const addLine=(y,cells)=>cells.forEach(([text,x,width])=>values.push(item(text,x,y,width)));
  addLine(700,[['Variant',30,42],['EV Calligraphy AWD Long Range',550,205]]);
  addLine(680,[['DIMENSION & WEIGHT',30,150]]);
  addLine(660,[['Overall (LxWxH)',30,110],['mm',450,14],['5,060 x 1,980 x 1,790',550,160]]);
  addLine(640,[['Wheelbase',30,70],['mm',450,14],['3,130',550,38]]);
  addLine(620,[['MOTOR & TRANSMISSION',30,170]]);
  addLine(600,[['Motor Type',30,70],['Permanent Magnet Synchronous',550,170]]);
  addLine(580,[['Maximum Output',30,95],['kW',450,18],['230',550,30]]);
  addLine(560,[['Maximum Torque',30,95],['Nm',450,18],['605',550,30]]);
  addLine(540,[['STEERING',30,80]]);
  addLine(520,[['Steering Type',30,85],['Motor-Driven Power Steering',550,165]]);
  addLine(500,[['Adjustment',30,60],['Electric Tilt and Telescopic',550,160]]);
  addLine(480,[['CHASSIS',30,80]]);
  addLine(460,[['Suspension',30,70],['MacPherson Strut / Multi-Link',550,165]]);
  addLine(440,[['Brakes',30,45],['Disc-Type',550,55]]);
  addLine(420,[['Wheels (Tires)',30,80],['21 Alloy Wheels / 285/45R21',550,160]]);
  const result=analyzeHmpTextPages('IONIQ9',[{pageNumber:1,items:values}]);
  assert.equal(result.trims.length,1);
  const trim=result.trims[0];
  assert.equal(trim.sourceVariant,'EV Calligraphy AWD Long Range');
  const map=Object.fromEntries(trim.rows.map(row=>[row.specification,row.value]));
  assert.equal(map['Overall LxWxH'],'5,060 x 1,980 x 1,790');
  assert.equal(map['Maximum Output'],'230');
  assert.equal(map['Maximum Torque'],'605');
  assert.ok(trim.rows.some(row=>row.category==='Steering'));
  assert.ok(trim.rows.some(row=>row.category==='Chassis'));
});

test('detects dynamic KONA trim headers and rejects unrecognized variant text',()=>{
  const values=[];
  const addLine=(y,cells)=>cells.forEach(([text,x,width])=>values.push(item(text,x,y,width)));
  addLine(700,[['Variant',30,42],['1.6 HEV Premium 6DCT',550,125],['1.6 HEV GLS 6DCT',750,105]]);
  addLine(680,[['DIMENSION',30,90]]);
  addLine(660,[['Overall (LxWxH)',30,105],['mm',430,14],['4,350 x 1,825 x 1,585',550,140],['4,350 x 1,825 x 1,585',750,140]]);
  addLine(640,[['Wheelbase',30,70],['mm',430,14],['2,660',565,34],['2,660',765,34]]);
  addLine(620,[['ENGINE & TRANSMISSION',30,170]]);
  addLine(600,[['Type',30,28],['1.6 HEV',565,55],['1.6 HEV',765,55]]);
  addLine(580,[['Displacement',30,80],['cc',430,14],['1,580',565,35],['1,580',765,35]]);
  addLine(560,[['Maximum Output',30,95],['PS/rpm',425,34],['141/5,700',555,65],['141/5,700',755,65]]);
  addLine(540,[['Maximum Torque',30,95],['Nm/rpm',425,34],['147/4,000',555,65],['147/4,000',755,65]]);
  addLine(520,[['STEERING',30,80]]);
  addLine(500,[['Steering Type',30,85],['MDPS',565,35],['MDPS',765,35]]);
  addLine(480,[['Adjustment',30,60],['Tilt & Telescopic',565,90],['Tilt & Telescopic',765,90]]);
  addLine(460,[['CHASSIS',30,80]]);
  addLine(440,[['Suspension',30,70],['MacPherson Strut',565,95],['MacPherson Strut',765,95]]);
  addLine(420,[['Brakes',30,45],['Disc-Type',565,55],['Disc-Type',765,55]]);
  addLine(400,[['Wheels (Tires)',30,80],['18 Alloy Wheels',565,90],['18 Alloy Wheels',765,90]]);
  const result=analyzeHmpTextPages('KONA',[{pageNumber:1,items:values}]);
  assert.deepEqual(result.trims.map(trim=>trim.sourceVariant),['1.6 HEV Premium 6DCT','1.6 HEV GLS 6DCT']);
  const unknown=values.filter(entry=>!['1.6 HEV Premium 6DCT','1.6 HEV GLS 6DCT'].includes(entry.str));
  unknown.push(item('1.6 HEV Luxury 6DCT',550,700,125));
  assert.throws(()=>analyzeHmpTextPages('KONA',[{pageNumber:1,items:unknown}]),/Variant\/Trim header/);
});

test('supports the observed large KONA brochure size with a 200 MiB per-file ceiling',()=>{
  assert.equal(HMP_MAX_PDF_BYTES,200*1024*1024);
  assert.equal(HMP_HASH_CHUNK_BYTES,8*1024*1024);
  assert.ok(181.83*1024*1024 < HMP_MAX_PDF_BYTES);
});

test('fingerprints a Blob in bounded chunks including a final partial chunk',async()=>{
  const bytes=new Uint8Array(2500);
  for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
  const file=new Blob([bytes],{type:'application/pdf'});
  const result=await fingerprintHmpPdfFile(file,1024);
  assert.equal(result.chunkSize,1024);
  assert.equal(result.chunkHashes.length,3);
  const expected=[];
  for(let offset=0;offset<bytes.length;offset+=1024){
    const part=bytes.slice(offset,Math.min(bytes.length,offset+1024));
    const digest=await crypto.subtle.digest('SHA-256',part);
    expected.push(Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join(''));
  }
  assert.deepEqual(result.chunkHashes,expected);
});

test('reads requested byte ranges from a local Blob and validates the PDF signature',async()=>{
  class MockRangeTransport {
    constructor(length,initialData,progressiveDone,filename){this.length=length;this.initialData=initialData;this.filename=filename;this.ranges=[];}
    onDataRange(begin,chunk){this.ranges.push({begin,chunk});}
    onDataProgress(){}
    abort(){this.aborted=true;}
  }
  const bytes=new Uint8Array(256);
  bytes.set(new TextEncoder().encode('%PDF-1.7'));
  for(let i=8;i<bytes.length;i++)bytes[i]=i%251;
  const file=new Blob([bytes],{type:'application/pdf'});
  Object.defineProperty(file,'name',{value:'range-test.pdf'});
  const result=await createLocalFileRangeTransport({PDFDataRangeTransport:MockRangeTransport},file,32);
  assert.equal(result.transport.length,256);
  assert.equal(String.fromCharCode(...result.transport.initialData.slice(0,5)),'%PDF-');
  let received;
  const original=result.transport.onDataRange.bind(result.transport);
  const delivered=new Promise(resolve=>{
    result.transport.onDataRange=(begin,chunk)=>{original(begin,chunk);received={begin,chunk};resolve();};
  });
  result.transport.requestDataRange(64,96);
  await delivered;
  assert.equal(received.begin,64);
  assert.deepEqual(Array.from(received.chunk),Array.from(bytes.slice(64,96)));
  result.abort();
  assert.equal(result.transport.aborted,true);
});

test('rejects data without a real PDF signature before passing it to PDF.js',async()=>{
  class MockRangeTransport {constructor(length,initialData){this.length=length;this.initialData=initialData;}}
  const file=new Blob([new Uint8Array(128)],{type:'application/pdf'});
  await assert.rejects(createLocalFileRangeTransport({PDFDataRangeTransport:MockRangeTransport},file),/does not contain a valid PDF signature/);
});