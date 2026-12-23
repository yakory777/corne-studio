function validateUF2(data) {
  if(!data.length||data.length%512!==0)throw Error('Неверный размер файла UF2.');
  for(let i=0;i<data.length;i+=512) {
    if(data.readUInt32LE(i)!==0x0A324655||data.readUInt32LE(i+4)!==0x9E5D5157||data.readUInt32LE(i+508)!==0x0AB16F30)
      throw Error('Некорректный блок UF2: '+(i/512));
    if(data.readUInt32LE(i+16)>476)throw Error('Некорректный размер блока UF2.');
  }
}
module.exports={validateUF2};
