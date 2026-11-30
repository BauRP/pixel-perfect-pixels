import type { Lang } from "./i18n";

/** Selected-photo permission state, in every shipped locale. */
export const mediaAccessCopy: Record<Lang, { partial: string; denied: string; change: string }> = {
  en: { partial: "Only selected photos and videos are visible.", denied: "Access to photos and videos is limited.", change: "Change access" },
  ru: { partial: "Доступны только выбранные фото и видео.", denied: "Доступ к фото и видео ограничен.", change: "Изменить доступ" },
  kk: { partial: "Тек таңдалған фото мен бейнелер қолжетімді.", denied: "Фото мен бейнеге рұқсат шектеулі.", change: "Рұқсатты өзгерту" },
  pt: { partial: "Apenas as fotos e vídeos selecionados estão disponíveis.", denied: "O acesso a fotos e vídeos está limitado.", change: "Alterar acesso" },
  es: { partial: "Solo están disponibles las fotos y vídeos seleccionados.", denied: "El acceso a fotos y vídeos está limitado.", change: "Cambiar acceso" },
  fr: { partial: "Seules les photos et vidéos sélectionnées sont disponibles.", denied: "L’accès aux photos et vidéos est limité.", change: "Modifier l’accès" },
  ar: { partial: "تتوفر الصور ومقاطع الفيديو المحددة فقط.", denied: "الوصول إلى الصور والفيديوهات محدود.", change: "تغيير الوصول" },
  zh: { partial: "只能查看已选择的照片和视频。", denied: "照片和视频访问权限受限。", change: "更改访问权限" },
  ko: { partial: "선택한 사진과 동영상만 볼 수 있습니다.", denied: "사진 및 동영상 접근 권한이 제한되었습니다.", change: "접근 권한 변경" },
  ja: { partial: "選択した写真と動画のみ表示できます。", denied: "写真と動画へのアクセスが制限されています。", change: "アクセス権を変更" },
  de: { partial: "Nur ausgewählte Fotos und Videos sind verfügbar.", denied: "Der Zugriff auf Fotos und Videos ist eingeschränkt.", change: "Zugriff ändern" },
  it: { partial: "Sono disponibili solo le foto e i video selezionati.", denied: "L’accesso a foto e video è limitato.", change: "Modifica accesso" },
  tr: { partial: "Yalnızca seçilen fotoğraf ve videolar kullanılabilir.", denied: "Fotoğraf ve video erişimi kısıtlı.", change: "Erişimi değiştir" },
  pl: { partial: "Dostępne są tylko wybrane zdjęcia i filmy.", denied: "Dostęp do zdjęć i filmów jest ograniczony.", change: "Zmień dostęp" },
  hi: { partial: "केवल चुनी हुई फ़ोटो और वीडियो उपलब्ध हैं।", denied: "फ़ोटो और वीडियो की अनुमति सीमित है।", change: "अनुमति बदलें" },
  vi: { partial: "Chỉ có thể xem ảnh và video đã chọn.", denied: "Quyền truy cập ảnh và video bị giới hạn.", change: "Thay đổi quyền" },
  id: { partial: "Hanya foto dan video yang dipilih tersedia.", denied: "Akses foto dan video dibatasi.", change: "Ubah akses" },
};

/** A failed provider request is not a genuinely empty photo library. */
export const mediaScanRecoveryCopy: Record<Lang, { message: string; retry: string }> = {
  en: { message: "Could not refresh photos and videos.", retry: "Try again" },
  ru: { message: "Не удалось обновить фото и видео.", retry: "Повторить" },
  kk: { message: "Фото мен бейнелерді жаңарту мүмкін болмады.", retry: "Қайталау" },
  pt: { message: "Não foi possível atualizar fotos e vídeos.", retry: "Tentar novamente" },
  es: { message: "No se pudieron actualizar las fotos y vídeos.", retry: "Reintentar" },
  fr: { message: "Impossible d’actualiser les photos et vidéos.", retry: "Réessayer" },
  ar: { message: "تعذر تحديث الصور ومقاطع الفيديو.", retry: "إعادة المحاولة" },
  zh: { message: "无法刷新照片和视频。", retry: "重试" },
  ko: { message: "사진과 동영상을 새로 고칠 수 없습니다.", retry: "다시 시도" },
  ja: { message: "写真と動画を更新できませんでした。", retry: "再試行" },
  de: { message: "Fotos und Videos konnten nicht aktualisiert werden.", retry: "Erneut versuchen" },
  it: { message: "Impossibile aggiornare foto e video.", retry: "Riprova" },
  tr: { message: "Fotoğraf ve videolar yenilenemedi.", retry: "Tekrar dene" },
  pl: { message: "Nie udało się odświeżyć zdjęć i filmów.", retry: "Spróbuj ponownie" },
  hi: { message: "फ़ोटो और वीडियो अपडेट नहीं हो सके।", retry: "फिर कोशिश करें" },
  vi: { message: "Không thể làm mới ảnh và video.", retry: "Thử lại" },
  id: { message: "Foto dan video tidak dapat diperbarui.", retry: "Coba lagi" },
};

/** An unconfirmed result does not establish whether Android removed a file. */
export const mediaDeleteUnconfirmedCopy: Record<Lang, string> = {
  en: "Deletion not confirmed. Refreshing the gallery.",
  ru: "Удаление не подтверждено. Обновляем галерею.",
  kk: "Жою расталмады. Галерея жаңартылуда.",
  pt: "Exclusão não confirmada. Atualizando a galeria.",
  es: "Eliminación no confirmada. Actualizando la galería.",
  fr: "Suppression non confirmée. Actualisation de la galerie.",
  ar: "لم يتم تأكيد الحذف. جارٍ تحديث المعرض.",
  zh: "删除未确认。正在刷新图库。",
  ko: "삭제가 확인되지 않았습니다. 갤러리를 새로 고칩니다.",
  ja: "削除を確認できませんでした。ギャラリーを更新します。",
  de: "Löschen nicht bestätigt. Galerie wird aktualisiert.",
  it: "Eliminazione non confermata. Aggiornamento della galleria.",
  tr: "Silme doğrulanmadı. Galeri yenileniyor.",
  pl: "Nie potwierdzono usunięcia. Odświeżanie galerii.",
  hi: "हटाने की पुष्टि नहीं हुई। गैलरी अपडेट हो रही है।",
  vi: "Chưa xác nhận xóa. Đang làm mới thư viện.",
  id: "Penghapusan belum dikonfirmasi. Galeri sedang diperbarui.",
};

/** Safe copies are retained regardless of whether public deletion is confirmed. */
export const safeOriginalsUnconfirmedCopy: Record<Lang, string> = {
  en: "Deletion of {n} originals was not confirmed. Encrypted copies are saved.",
  ru: "Удаление оригиналов ({n}) не подтверждено. Зашифрованные копии сохранены.",
  kk: "{n} түпнұсқаның жойылуы расталмады. Шифрланған көшірмелер сақталды.",
  pt: "A exclusão de {n} originais não foi confirmada. As cópias criptografadas foram salvas.",
  es: "No se confirmó la eliminación de {n} originales. Se guardaron las copias cifradas.",
  fr: "La suppression de {n} originaux n’a pas été confirmée. Les copies chiffrées sont enregistrées.",
  ar: "لم يتم تأكيد حذف {n} من الملفات الأصلية. تم حفظ النسخ المشفرة.",
  zh: "未确认删除 {n} 个原文件。加密副本已保存。",
  ko: "원본 {n}개의 삭제가 확인되지 않았습니다. 암호화된 사본은 저장되었습니다.",
  ja: "元ファイル {n} 件の削除は未確認です。暗号化されたコピーは保存済みです。",
  de: "Das Löschen von {n} Originalen wurde nicht bestätigt. Verschlüsselte Kopien sind gespeichert.",
  it: "L’eliminazione di {n} originali non è stata confermata. Le copie cifrate sono salvate.",
  tr: "{n} orijinalin silindiği doğrulanmadı. Şifrelenmiş kopyalar kaydedildi.",
  pl: "Nie potwierdzono usunięcia {n} oryginałów. Zaszyfrowane kopie zapisano.",
  hi: "{n} मूल फ़ाइलों को हटाने की पुष्टि नहीं हुई। एन्क्रिप्ट की गई प्रतियाँ सहेजी गई हैं।",
  vi: "Chưa xác nhận xóa {n} bản gốc. Các bản sao mã hóa đã được lưu.",
  id: "Penghapusan {n} file asli belum dikonfirmasi. Salinan terenkripsi telah disimpan.",
};
