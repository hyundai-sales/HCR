import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { analyzeHmpTextPages, normalizePdfText, detectOcrCategoryHeadingForTest, flattenTesseractBlocks, ocrWordsToPdfItems, createHmpPdfChunkManifest, HMP_PDF_MAX_BYTES, HMP_PDF_HASH_CHUNK_SIZE } from '../hmp-pdfjs-import.js';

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

test('flattens Tesseract.js v6 structured blocks into positioned words',()=>{
  const words=flattenTesseractBlocks([{
    paragraphs:[{lines:[{words:[
      {text:'VARIANT',confidence:91,bbox:{x0:1,y0:2,x1:30,y1:12}},
      {text:'1.6',confidence:88,bbox:{x0:35,y0:2,x1:48,y1:12}}
    ]}]}]
  }]);
  assert.equal(words.length,2);
  assert.equal(words[0].text,'VARIANT');
  assert.equal(words[1].text,'1.6');
});

test('converts OCR word boxes into PDF text coordinates and filters low-confidence words',()=>{
  const items=ocrWordsToPdfItems([
    {text:'VARIANT',confidence:92,bbox:{x0:30,y0:20,x1:80,y1:34}},
    {text:'noise',confidence:12,bbox:{x0:90,y0:20,x1:120,y1:34}}
  ],2,800);
  assert.equal(items.length,1);
  assert.equal(items[0].str,'VARIANT');
  assert.equal(items[0].width,25);
  assert.equal(items[0].height,7);
  assert.equal(items[0].transform[4],15);
  assert.equal(items[0].transform[5],783);
});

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

test('reassembles an exact single-trim header split across adjacent OCR baselines',()=>{
  const values=[];
  const add=(y,cells)=>cells.forEach(([text,x,width])=>values.push(item(text,x,y,width)));
  add(700,[['HYUNDAI IONIQ 5 N',30,110]]);
  add(696,[['EV',550,14]]);
  add(692,[['AWD',570,22]]);
  add(670,[['DIMENSIONS & WEIGHT',30,140]]);
  add(650,[['Overall Length x Width x Height',30,180],['4715 x 1940 x 1585',550,120]]);
  add(630,[['Curb Weight',30,75],['2,200 - 2,230',550,85]]);
  add(610,[['Wheelbase',30,60],['3000',550,30]]);
  add(590,[['ENGINE & TRANSMISSION',30,150]]);
  add(570,[['Electric Motor Type',30,105],['Permanent Magnet Synchronous',550,150]]);
  add(550,[['Maximum Output',30,90],['609 / 650ps',550,65]]);
  add(530,[['Maximum Torque',30,90],['740 / 770 Nm',550,70]]);
  add(510,[['Battery Type',30,65],['Lithium-Ion',550,65]]);
  add(490,[['Battery Capacity',30,90],['84.0 kWh',550,55]]);
  add(470,[['STEERING',30,60]]);
  add(450,[['Steering Type',30,80],['Motor-Driven Power Steering',550,140]]);
  add(430,[['CHASSIS',30,55]]);
  add(410,[['Drivetrain',30,60],['All Wheel Drive',550,80]]);
  add(390,[['Suspension',30,65],['Front/Rear - MacPherson Strut / Multi Link',550,190]]);
  add(370,[['Brakes',30,40],['Front/Rear - Disc - Type',550,120]]);
  const result=analyzeHmpTextPages('IONIQ5N',[{pageNumber:1,items:values}]);
  assert.equal(result.trims.length,1);
  assert.equal(result.trims[0].sourceVariant,'EV AWD');
  assert.ok(result.trims[0].rows.length>=10);
});

test('parses IONIQ 5 N two-column brochure tables when OCR misses EV AWD header',()=>{
  const values=[];
  const add=(y,cells)=>cells.forEach(([text,x,width])=>values.push(item(text,x,y,width)));
  add(760,[['IONIQ 5 N',20,65],['EV AWD',230,45],['IONIQ 5 N',320,65],['EV AWD',530,45]]);
  add(740,[['DIMENSIONS & WEIGHT',20,120],['INTERIOR & CONVENIENCE',320,140]]);
  add(720,[['Overall Length x Width x Height',20,145],['4715 x 1940 x 1585',205,80],['Drive Mode Select',320,85],['With',520,25]]);
  add(700,[['Curb Weight',20,55],['2200 - 2230',205,60],['Instrument Cluster',320,90],['12.3 TFT LCD',520,65]]);
  add(680,[['Wheelbase',20,45],['3000',205,30],['Head Up Display',320,80],['With',520,25]]);
  add(660,[['ENGINE & TRANSMISSION',20,130],['Rear View Mirror',320,90],['Electrochromic Mirror',460,90]]);
  add(640,[['Electric Motor Type',20,95],['Permanent Magnet Synchronous',205,90],['STEERING',320,50]]);
  add(620,[['Maximum Output',20,75],['609 / 650ps',205,60],['Steering Type',320,65],['Motor-Driven Power Steering',460,110]]);
  add(600,[['Maximum Torque',20,80],['740 / 770 Nm',205,65],['CHASSIS',320,45]]);
  add(580,[['Battery Type',20,55],['Lithium-Ion',205,55],['Drivetrain',320,45],['All Wheel Drive',460,65]]);
  add(560,[['Battery Capacity',20,80],['84.0 kWh',205,50],['Suspension',320,55],['MacPherson / Multi Link',460,100]]);
  add(540,[['Voltage',20,35],['697V',205,25],['Brakes',320,35],['Disc Type',460,45]]);
  add(520,[['Range on a Single Charge',20,120],['448 km',205,35]]);
  const result=analyzeHmpTextPages('IONIQ5N',[{pageNumber:1,items:values}]);
  assert.equal(result.trims.length,1);
  assert.equal(result.trims[0].sourceVariant,'EV AWD');
  assert.ok(result.trims[0].rows.some(row=>row.specification==='Maximum Output'));
  assert.ok(result.trims[0].rows.some(row=>row.specification==='Steering Type'));
  assert.ok(result.trims[0].rows.some(row=>row.specification==='Drive Mode Select'));
});

test('skips non-specification IONIQ 5 N cover pages and continues to the specification page',()=>{
  const coverWords='IONIQ 5 N Three exterior views light blue performance design front rear side profile discover experience'.split(' ');
  const cover=coverWords.map((word,index)=>item(word,20+(index%8)*72,760-Math.floor(index/8)*24,Math.max(18,word.length*5)));

  const values=[];
  const add=(y,cells)=>cells.forEach(([text,x,width])=>values.push(item(text,x,y,width)));
  add(760,[['IONIQ 5 N',20,65],['EV AWD',230,45],['IONIQ 5 N',320,65],['EV AWD',530,45]]);
  add(740,[['DIMENSIONS & WEIGHT',20,120],['INTERIOR & CONVENIENCE',320,140]]);
  add(720,[['Overall Length x Width x Height',20,145],['4715 x 1940 x 1585',205,80],['Drive Mode Select',320,85],['With',520,25]]);
  add(700,[['Curb Weight',20,55],['2200 - 2230',205,60],['Instrument Cluster',320,90],['12.3 TFT LCD',520,65]]);
  add(680,[['Wheelbase',20,45],['3000',205,30],['Head Up Display',320,80],['With',520,25]]);
  add(660,[['ENGINE & TRANSMISSION',20,130],['Rear View Mirror',320,90],['Electrochromic Mirror',460,90]]);
  add(640,[['Electric Motor Type',20,95],['Permanent Magnet Synchronous',205,90],['STEERING',320,50]]);
  add(620,[['Maximum Output',20,75],['609 / 650ps',205,60],['Steering Type',320,65],['Motor-Driven Power Steering',460,110]]);
  add(600,[['Maximum Torque',20,80],['740 / 770 Nm',205,65],['CHASSIS',320,45]]);
  add(580,[['Battery Type',20,55],['Lithium-Ion',205,55],['Drivetrain',320,45],['All Wheel Drive',460,65]]);
  add(560,[['Battery Capacity',20,80],['84.0 kWh',205,50],['Suspension',320,55],['MacPherson / Multi Link',460,100]]);
  add(540,[['Voltage',20,35],['697V',205,25],['Brakes',320,35],['Disc Type',460,45]]);
  add(520,[['Range on a Single Charge',20,120],['448 km',205,35]]);

  const result=analyzeHmpTextPages('IONIQ5N',[
    {pageNumber:1,items:cover},
    {pageNumber:2,items:values}
  ]);
  assert.equal(result.trims.length,1);
  assert.equal(result.trims[0].sourceVariant,'EV AWD');
  assert.ok(result.trims[0].rows.some(row=>row.specification==='Maximum Output'));
});

test('recognizes OCR category headings with harmless text noise',()=>{
  assert.equal(detectOcrCategoryHeadingForTest('DIMENSIONS | WEIGHT'),'Dimensions');
  assert.equal(detectOcrCategoryHeadingForTest('ENGINE & TRANSMISSION'),'Engine');
  assert.equal(detectOcrCategoryHeadingForTest('STEERING'),'Steering');
  assert.equal(detectOcrCategoryHeadingForTest('CHASSIS'),'Chassis');
  assert.equal(detectOcrCategoryHeadingForTest('Maximum Engine Output'),'');
});

test('recognizes an exact configured single-trim header without a Variant marker',()=>{
  const values=[];
  const add=(y,cells)=>cells.forEach(([text,x,width])=>values.push(item(text,x,y,width)));
  add(700,[['EV AWD',550,45]]);
  add(680,[['DIMENSIONS',30,90]]);
  add(660,[['Overall Length',30,90],['4,715 mm',550,55]]);
  add(640,[['Overall Width',30,85],['1,940 mm',550,55]]);
  add(620,[['Overall Height',30,90],['1,585 mm',550,55]]);
  add(600,[['Wheelbase',30,65],['2,755 mm',550,55]]);
  add(580,[['ENGINE',30,55]]);
  add(560,[['Motor Type',30,65],['Dual Motor',550,60]]);
  add(540,[['Maximum Power',30,85],['650 PS',550,45]]);
  add(520,[['Maximum Torque',30,85],['770 Nm',550,45]]);
  add(500,[['Battery Capacity',30,90],['84 kWh',550,45]]);
  add(480,[['STEERING',30,60]]);
  add(460,[['Steering Type',30,80],['Rack and Pinion',550,90]]);
  add(440,[['CHASSIS',30,55]]);
  add(420,[['Suspension Front',30,90],['MacPherson Strut',550,95]]);
  add(400,[['Suspension Rear',30,90],['Multi-link',550,60]]);
  add(380,[['Brakes Front',30,75],['Ventilated Disc',550,90]]);
  const result=analyzeHmpTextPages('IONIQ5N',[{pageNumber:1,items:values}]);
  assert.equal(result.trims.length,1);
  assert.equal(result.trims[0].sourceVariant,'EV AWD');
  assert.ok(result.trims[0].rows.length>=10);
});

test('rejects image-only or incomplete PDFs',()=>{
  assert.throws(
    ()=>analyzeHmpTextPages('VENUE',[{pageNumber:1,items:[item('Only a paragraph',30,700)]}]),
    /not contain enough readable text/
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

test('supports the 220 MB brochure ceiling and uses bounded verification chunks',()=>{
  assert.equal(HMP_PDF_MAX_BYTES,220*1024*1024);
  assert.equal(HMP_PDF_HASH_CHUNK_SIZE,16*1024*1024);
});

test('creates ordered SHA-256 chunk manifests without requiring a whole-file read',async()=>{
  const bytes=new Uint8Array(160000);
  bytes.set(new TextEncoder().encode('%PDF-'),0);
  for(let index=5;index<bytes.length;index++)bytes[index]=(index*31)%251;
  const file=new Blob([bytes],{type:'application/pdf'});
  const chunkSize=65536;
  const manifest=await createHmpPdfChunkManifest(file,chunkSize);
  const expected=[];
  for(let start=0;start<bytes.length;start+=chunkSize){
    expected.push(createHash('sha256').update(bytes.subarray(start,Math.min(bytes.length,start+chunkSize))).digest('hex'));
  }
  assert.deepEqual(manifest.chunkHashes,expected);
  const manifestText=['HMP-PDF-CHUNKS-v1',String(file.size),String(chunkSize),...expected].join('\n');
  assert.equal(manifest.manifestSha256,createHash('sha256').update(manifestText).digest('hex'));
});

test('rejects files without a real PDF signature even when the filename looks valid',async()=>{
  const file=new Blob(['not a PDF'.padEnd(2048,'x')],{type:'application/pdf'});
  Object.defineProperty(file,'name',{value:'HYUNDAI-KONA.pdf'});
  await assert.rejects(()=>createHmpPdfChunkManifest(file),/valid PDF signature/);
});
