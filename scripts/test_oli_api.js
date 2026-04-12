const https = require('https');

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, data }));
    }).on('error', reject);
  });
}

(async () => {
  console.log('==========================================');
  console.log('🧪 TESTANDO ROTAS DO OLI TRACKER');
  console.log('==========================================\n');

  try {
    console.log('➡️ TESTE 1: Tentando puxar stats por NOME (/api/stats/nazctrl)');
    const res1 = await fetchUrl('https://olitracker.com/api/stats/nazctrl');
    console.log(`Status: ${res1.status}`);
    console.log(`Corpo (inicio): ${res1.data.slice(0, 150)}\n`);

    console.log('➡️ TESTE 2: Tentando procurar o Epic ID por NOME (/api/search?name=nazctrl)');
    const res2 = await fetchUrl('https://olitracker.com/api/search?name=nazctrl');
    console.log(`Status: ${res2.status}`);
    const parsedData = JSON.parse(res2.data);
    console.log('Corpo Completo:\n', JSON.stringify(parsedData, null, 2));
        
    if (res2.status === 200 && res2.data.length > 5) {
      const arr = JSON.parse(res2.data);
      const epicId = arr[0].id;
      console.log(`✔️ EPIC ID Encontrado: ${epicId}\n`);
            
      console.log(`➡️ TESTE 3: Tentando puxar stats pelo EPIC ID (/api/stats/${epicId})`);
      const res3 = await fetchUrl(`https://olitracker.com/api/stats/${epicId}`);
      console.log(`Status: ${res3.status}`);
      console.log(`Corpo (inicio): ${res3.data.slice(0, 150)}...\n`);
    }
  } catch (err) {
    console.error('Erro no script:', err);
  }
})();
