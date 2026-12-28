---
name: world-degisikligi-testleri
description: "Dünya üretimini değiştiren işte hangi testler kırılır, ada cwd'sinden neler koşar"
metadata:
  node_type: memory
  type: project
  originSessionId: b4171c29-0251-4acc-abcd-a9d1051f139e
  modified: 2026-12-28T21:54:36.446Z
---

- Tam `pnpm test` 10 dakikayı aşar: arka planda ve uzun `timeout` ile koştur.
- Yol, fixture ya da scatter değişince snapshot'lar (`vitest run -u`) ve elle tutulan hash kilitleri kırılır; bunlar beklenen. 30-seed yerleşim testlerindeki düşüş gerçek bug'dır.
- Yola yapılan "yanından geçme cezası" lot düşürdü (QA lab), çift yolu da azaltmadı; geri alındı.
- DevOps meydanını 4 → 5 yapmak geyser seviyesi, fumarole oranı ve ember köprüsü testlerini bozar.

**Why:** tam koşu pahalı; körlemesine deneme birkaç tur kaybettirdi.
**How to apply:** önce etkilenen `plans-*.test.ts` dosyaları, sonunda bir kez tam koşu. Ada package.json'ında `shots` yok, `git -C` izin dışı.
