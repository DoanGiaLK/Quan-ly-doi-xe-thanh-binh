/**
 * ============================================================================
 * APP QUẢN LÝ ĐỘI XE 30 CHIẾC (6 XE CÔNG TY + 24 XE LIÊN KẾT HKD)
 * Nền tảng: Google Apps Script + Google Sheets trên Google Drive (0 đồng)
 * Phiên bản: Nháp 1 - Khởi tạo CSDL chung + Phân quyền + Phân hệ 1 (Xe - Tài xế - HKD)
 * ============================================================================
 */

const SHEET_NAMES = {
  USERS: 'Users',
  HKD: 'HKD',
  XE_TAIXE: 'Xe_TaiXe',
  BAO_DUONG: 'BaoDuong_XeCty',
  KHACH_HANG: 'KhachHang',
  BOOKINGS: 'Bookings',
  HD_DAU_RA: 'HoaDon_DauRa',
  HD_DAU_VAO: 'HoaDon_DauVao',
  THU_CHI: 'ThuChi_CongNo',
  AUDIT_LOG: 'AuditLog',
  MAIL_QUEUE: 'Mail_Booking_Queue',
  ARCHIVES: 'Monthly_Archives'
};

/**
 * Mở giao diện Web App (nếu chạy trực tiếp trên GAS) hoặc kiểm tra trạng thái API (nếu gọi từ GitHub Pages)
 */
function doGet(e) {
  if (e && e.parameter && e.parameter.ping === '1') {
    return jsonResponse({ success: true, message: 'Fleet API Ready', time: new Date().toISOString() });
  }
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Quản Lý Đội Xe 30 Chiếc - Nội Bộ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * CỔNG API CHÍNH CHO GITHUB PAGES (HƯỚNG 2)
 * Frontend gửi POST dạng text/plain JSON để không bị chặn CORS preflight.
 */
function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action;
    const user = body.user || null;
    const payload = body.payload || {};

    let result;
    switch (action) {
      case 'login':
        result = apiLogin(payload.username, payload.password);
        break;
      case 'getBootstrap':
        result = apiGetBootstrap(payload.month);
        break;
      case 'saveHKD':
        result = apiSaveHKD(user, payload);
        break;
      case 'saveVehicle':
        result = apiSaveVehicle(user, payload);
        break;
      case 'saveMaintenance':
        result = apiSaveMaintenance(user, payload);
        break;
      case 'saveCustomer':
        result = apiSaveCustomer(user, payload);
        break;
      case 'saveBooking':
        result = apiSaveBooking(user, payload);
        break;
      case 'toggleBookingLock':
        result = apiToggleBookingLock(user, payload.bookingId, payload.lockState);
        break;
      case 'scanGmail':
        result = scanGmailBookingsByAI();
        break;
      case 'approveMail':
        result = apiApproveMailBooking(user, payload.queueId, payload.bookingPayloads);
        break;
      case 'rejectMail':
        result = apiRejectMailBooking(user, payload.queueId);
        break;
      case 'saveInvoiceOut':
        result = apiSaveInvoiceOut(user, payload);
        break;
      case 'saveInvoiceIn':
        result = apiSaveInvoiceIn(user, payload);
        break;
      case 'saveCashflow':
        result = apiSaveCashflow(user, payload);
        break;
      case 'finalizeAccounting':
        result = apiFinalizeBookingAccounting(user, payload.bookingId);
        break;
      case 'archiveMonth':
        result = apiArchiveMonthToDrive(user, payload.month);
        break;
      default:
        throw new Error('Không hỗ trợ action: ' + action);
    }
    return jsonResponse({ success: true, data: result });
  } catch (err) {
    return jsonResponse({ success: false, message: err.message || String(err) });
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * TẢI DỮ LIỆU TỐI ƯU THEO THÁNG (Chịu tải mượt 1.000+ dòng Booking/tháng)
 * @param {string} monthStr Định dạng 'YYYY-MM' (VD: '2026-12') hoặc 'ALL'
 */
function apiGetBootstrap(monthStr) {
  const ym = monthStr || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  const allBookings = getSheetData(SHEET_NAMES.BOOKINGS);
  const allInvOut = getSheetData(SHEET_NAMES.HD_DAU_RA);
  const allInvIn = getSheetData(SHEET_NAMES.HD_DAU_VAO);
  const allCash = getSheetData(SHEET_NAMES.THU_CHI);
  const allMail = getSheetData(SHEET_NAMES.MAIL_QUEUE);

  const filterByMonth = (ym !== 'ALL');
  // Lọc Booking: lấy tất cả chuyến trong tháng đang chọn + các chuyến cũ chưa xuất HĐ hoặc chưa chốt KT
  const bookings = filterByMonth
    ? allBookings.filter(b =>
        String(b.ngay_di || '').startsWith(ym) ||
        (b.trang_thai_chuyen !== 'Huy' && (b.trang_thai_hd !== 'DaXuat' || b.trang_thai_kt !== 'DaChot'))
      )
    : allBookings;

  const invoicesOut = filterByMonth
    ? allInvOut.filter(x => String(x.ngay_xuat || '').startsWith(ym))
    : allInvOut;

  const invoicesIn = filterByMonth
    ? allInvIn.filter(x => String(x.ngay_hd || '').startsWith(ym))
    : allInvIn;

  const cashflows = filterByMonth
    ? allCash.filter(x => String(x.ngay_giao_dich || '').startsWith(ym))
    : allCash;

  // Hàng đợi Mail: chỉ trả về các mail chờ duyệt + 20 mail xử lý gần nhất cho nhẹ
  const pendingMail = allMail.filter(m => m.status === 'CHO_DUYET');
  const doneMail = allMail.filter(m => m.status !== 'CHO_DUYET').slice(-20);

  return {
    month: ym,
    totalBookingsInDb: allBookings.length,
    hkds: getSheetData(SHEET_NAMES.HKD),
    vehicles: getSheetData(SHEET_NAMES.XE_TAIXE),
    maintenances: getSheetData(SHEET_NAMES.BAO_DUONG),
    customers: getSheetData(SHEET_NAMES.KHACH_HANG),
    bookings: bookings,
    mailQueue: pendingMail.concat(doneMail),
    invoicesOut: invoicesOut,
    invoicesIn: invoicesIn,
    cashflows: cashflows,
    archives: getSheetData(SHEET_NAMES.ARCHIVES)
  };
}

/**
 * CHỐT & LƯU TRỮ 1 THÁNG RA 1 FILE GOOGLE SHEETS RIÊNG TRÊN GOOGLE DRIVE
 * Điều kiện: Toàn bộ chuyến (trừ Hủy) trong tháng đó phải đã xuất Hóa đơn (DaXuat) và Kế toán đã chốt (DaChot).
 */
function apiArchiveMonthToDrive(user, monthStr) {
  checkPermission(user, ['ACCOUNTANT']);
  const ym = String(monthStr || '').trim();
  if (!/^\d{4}-\d{2}$/.test(ym)) throw new Error('Định dạng tháng không hợp lệ (cần YYYY-MM, VD: 2026-12).');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const bkRows = getSheetData(SHEET_NAMES.BOOKINGS).filter(b => String(b.ngay_di || '').startsWith(ym));
  if (bkRows.length === 0) throw new Error('Không có chuyến Booking nào trong tháng ' + ym + ' để lưu trữ.');

  const unfinished = bkRows.filter(b =>
    b.trang_thai_chuyen !== 'Huy' && (b.trang_thai_hd !== 'DaXuat' || b.trang_thai_kt !== 'DaChot')
  );
  if (unfinished.length > 0) {
    throw new Error(`Tháng ${ym} vẫn còn ${unfinished.length} chuyến chưa xuất Hóa đơn hoặc chưa Chốt Kế toán! Vui lòng hoàn tất trước khi tạo file lưu trữ.`);
  }

  // Tạo file Google Sheets lưu trữ riêng cho tháng đó, di chuyển vào cùng thư mục Google Drive với file CSDL chính
  const fileName = 'LuuTru_DoiXeThanhBinh_' + ym;
  const archiveSs = SpreadsheetApp.create(fileName);
  const archiveFile = DriveApp.getFileById(archiveSs.getId());
  const parentFolders = DriveApp.getFileById(ss.getId()).getParents();
  if (parentFolders.hasNext()) {
    archiveFile.moveTo(parentFolders.next());
  }

  // Hàm phụ: lọc dữ liệu tháng ym từ sheet nguồn -> copy sang file lưu trữ -> xóa khỏi sheet nguồn
  function moveMonthSheetData(sheetName, dateColIndex) {
    const srcSheet = ss.getSheetByName(sheetName);
    const allVals = srcSheet.getDataRange().getValues();
    const headers = allVals[0];
    const keep = [headers];
    const moved = [];

    for (let i = 1; i < allVals.length; i++) {
      const row = allVals[i];
      const cell = row[dateColIndex];
      const dStr = cell instanceof Date
        ? Utilities.formatDate(cell, Session.getScriptTimeZone(), 'yyyy-MM-dd')
        : String(cell || '');
      if (dStr.startsWith(ym)) moved.push(row);
      else keep.push(row);
    }

    const dstSheet = archiveSs.insertSheet(sheetName);
    dstSheet.getRange(1, 1, 1, headers.length).setValues([headers]).setBackground('#1e293b').setFontColor('#ffffff').setFontWeight('bold');
    if (moved.length > 0) {
      dstSheet.getRange(2, 1, moved.length, headers.length).setValues(moved);
    }
    dstSheet.setFrozenRows(1);

    if (moved.length > 0) {
      srcSheet.clearContents();
      srcSheet.getRange(1, 1, keep.length, headers.length).setValues(keep);
    }
    return moved.length;
  }

  const bkCount = moveMonthSheetData(SHEET_NAMES.BOOKINGS, 6);      // cột ngay_di (index 6)
  const invOutCount = moveMonthSheetData(SHEET_NAMES.HD_DAU_RA, 2); // cột ngay_xuat (index 2)
  const invInCount = moveMonthSheetData(SHEET_NAMES.HD_DAU_VAO, 2); // cột ngay_hd (index 2)
  const cashCount = moveMonthSheetData(SHEET_NAMES.THU_CHI, 1);     // cột ngay_giao_dich (index 1)

  // Xóa Sheet1 mặc định của file mới tạo
  const defaultSheet = archiveSs.getSheetByName('Sheet1') || archiveSs.getSheetByName('Trang tính1');
  if (defaultSheet && archiveSs.getSheets().length > 1) {
    archiveSs.deleteSheet(defaultSheet);
  }

  // Ghi nhận vào bảng Monthly_Archives trong file chính
  const archSheet = ss.getSheetByName(SHEET_NAMES.ARCHIVES);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const archId = 'ARC-' + ym;
  const fileUrl = archiveSs.getUrl();
  archSheet.appendRow([archId, ym, fileName, fileUrl, bkCount, invOutCount, invInCount, cashCount, user.full_name, now]);
  appendAuditLog(user, 'ARCHIVE_MONTH', SHEET_NAMES.ARCHIVES, archId, `Lưu trữ tháng ${ym}: ${bkCount} chuyến -> ${fileName}`);

  return { success: true, fileName: fileName, fileUrl: fileUrl, bkCount: bkCount };
}

/**
 * HÀM LƯU TRỮ CUỐI NĂM / CUỐI QUÝ: Chuyển các Booking đã chốt & khóa của năm cũ sang sheet Archive
 * Giúp sheet Bookings chính luôn nhẹ tênh dù chạy 1.000+ chuyến/tháng!
 */
function archiveClosedBookings(yearStr) {
  const targetYear = String(yearStr || (new Date().getFullYear() - 1));
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const bkSheet = ss.getSheetByName(SHEET_NAMES.BOOKINGS);
  const data = bkSheet.getDataRange().getValues();
  if (data.length <= 1) return 'Không có dữ liệu để lưu trữ.';

  const headers = data[0];
  const keepRows = [headers];
  const archiveRows = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const ngayDi = row[6] instanceof Date
      ? Utilities.formatDate(row[6], Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(row[6] || '');
    const isLocked = isTrue(row[28]);
    if (ngayDi.startsWith(targetYear) && isLocked) {
      archiveRows.push(row);
    } else {
      keepRows.push(row);
    }
  }

  if (archiveRows.length === 0) return 'Không có chuyến đã khóa nào của năm ' + targetYear;

  const archName = 'Bookings_Archive_' + targetYear;
  let archSheet = ss.getSheetByName(archName);
  if (!archSheet) {
    archSheet = ss.insertSheet(archName);
    archSheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  archSheet.getRange(archSheet.getLastRow() + 1, 1, archiveRows.length, headers.length).setValues(archiveRows);

  bkSheet.clearContents();
  bkSheet.getRange(1, 1, keepRows.length, headers.length).setValues(keepRows);
  return `Đã chuyển ${archiveRows.length} chuyến đã chốt năm ${targetYear} sang sheet ${archName}!`;
}

/**
 * BƯỚC 0: CHẠY HÀM NÀY 1 LẦN DUY NHẤT ĐỂ TỰ ĐỘNG TẠO 10 SHEET CSDL & DỮ LIỆU MẪU
 */
function initDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const schemas = {
    [SHEET_NAMES.USERS]: [
      'user_id', 'username', 'password', 'full_name', 'role', 'active', 'last_login'
    ],
    [SHEET_NAMES.HKD]: [
      'hkd_id', 'ten_hkd', 'chu_ho', 'mst', 'sdt', 'so_tk', 'ngan_hang',
      'hinh_thuc_tinh', 'ty_le_phan_tram', 'trang_thai', 'ghi_chu', 'updated_by', 'updated_at'
    ],
    [SHEET_NAMES.XE_TAIXE]: [
      'xe_id', 'bien_so', 'loai_xe', 'hieu_xe', 'so_huu', 'hkd_id', 'trang_thai_xe',
      'han_dang_kiem', 'han_bh_tnds', 'han_bh_vat_chat', 'han_phu_hieu',
      'ten_tai_xe', 'sdt_tai_xe', 'cccd_tai_xe', 'hang_bang_lai', 'han_bang_lai',
      'ghi_chu', 'updated_by', 'updated_at'
    ],
    [SHEET_NAMES.BAO_DUONG]: [
      'bd_id', 'xe_id', 'bien_so', 'ngay_thuc_hien', 'km_hien_tai', 'hang_muc',
      'chi_phi', 'nha_cung_cap', 'ngay_hen_tiep', 'km_hen_tiep', 'co_hoa_don',
      'ghi_chu', 'created_by', 'created_at'
    ],
    [SHEET_NAMES.KHACH_HANG]: [
      'kh_id', 'ten_khach_hang', 'ten_cong_ty_hd', 'mst', 'dia_chi_hd',
      'email_hd', 'nguoi_lien_he', 'sdt', 'chu_ky_cong_no', 'ghi_chu'
    ],
    [SHEET_NAMES.BOOKINGS]: [
      'booking_id', 'ngay_tao', 'code_chuyen', 'kh_id', 'ten_khach', 'loai_xe_yeu_cau',
      'ngay_di', 'gio_don', 'ngay_ve', 'lo_trinh', 'diem_don', 'diem_tra', 'guide',
      'xe_id', 'bien_so', 'so_huu', 'hkd_id', 'ten_tai_xe', 'sdt_tai_xe',
      'gia_ban_khach', 'phat_sinh_khach', 'tong_thu_khach', 'gia_tra_hkd',
      'chi_phi_chuyen_xe_cty', 'trang_thai_chuyen', 'trang_thai_hd',
      'hoa_don_id', 'trang_thai_kt', 'is_locked', 'ghi_chu', 'updated_by', 'updated_at'
    ],
    [SHEET_NAMES.HD_DAU_RA]: [
      'hd_ra_id', 'so_hoa_don', 'ngay_xuat', 'kh_id', 'ten_cong_ty', 'mst',
      'ds_booking_ids', 'tien_truoc_vat', 'thue_suat', 'tien_vat', 'tong_cong',
      'trang_thai', 'ghi_chu', 'created_by', 'created_at'
    ],
    [SHEET_NAMES.HD_DAU_VAO]: [
      'hd_vao_id', 'so_hoa_don', 'ngay_hd', 'loai_chi', 'doi_tuong_id', 'ten_ncc',
      'mst_ncc', 'tien_truoc_vat', 'tien_vat', 'tong_cong', 'ky_doi_chieu',
      'ghi_chu', 'created_by', 'created_at'
    ],
    [SHEET_NAMES.THU_CHI]: [
      'phieu_id', 'ngay_giao_dich', 'loai_phieu', 'doi_tuong_id', 'ten_doi_tuong',
      'hinh_thuc', 'so_tien', 'tham_chieu_id', 'noi_dung', 'created_by', 'created_at'
    ],
    [SHEET_NAMES.AUDIT_LOG]: [
      'log_id', 'timestamp', 'username', 'role', 'action', 'target_sheet', 'record_id', 'detail'
    ],
    [SHEET_NAMES.MAIL_QUEUE]: [
      'queue_id', 'gmail_msg_id', 'received_at', 'sender', 'subject', 'summary', 'raw_snippet',
      'est_code_chuyen', 'est_kh_id', 'est_ten_khach', 'est_loai_xe', 'est_ngay_di', 'est_ngay_ve', 'est_gio_don',
      'est_lo_trinh', 'est_diem_don', 'est_diem_tra', 'est_guide', 'est_gia_ban', 'est_ghi_chu',
      'est_days_json', 'status', 'booking_id_created', 'reviewed_by', 'reviewed_at'
    ],
    [SHEET_NAMES.ARCHIVES]: [
      'archive_id', 'month_str', 'file_name', 'file_url', 'booking_count',
      'inv_out_count', 'inv_in_count', 'cash_count', 'archived_by', 'archived_at'
    ]
  };

  Object.keys(schemas).forEach(name => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      const headers = schemas[name];
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setBackground('#1e293b')
        .setFontColor('#ffffff')
        .setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  });

  // Khởi tạo 6 tài khoản mặc định (1 Admin + 5 nhân sự) nếu chưa có
  const userSheet = ss.getSheetByName(SHEET_NAMES.USERS);
  if (userSheet.getLastRow() === 1) {
    const defaultUsers = [
      ['U01', 'admin', '123456', 'Quản Trị Viên (Anh)', 'ADMIN', 'TRUE', ''],
      ['U02', 'booking', '123456', 'NV Booking & Điều Xe', 'BOOKING', 'TRUE', ''],
      ['U03', 'doixe', '123456', 'NV Quản Lý Xe & HKD', 'FLEET', 'TRUE', ''],
      ['U04', 'hoadon', '123456', 'NV Xuất Hóa Đơn', 'INVOICE', 'TRUE', ''],
      ['U05', 'ketoan1', '123456', 'Kế Toán 1', 'ACCOUNTANT', 'TRUE', ''],
      ['U06', 'ketoan2', '123456', 'Kế Toán 2', 'ACCOUNTANT', 'TRUE', '']
    ];
    userSheet.getRange(2, 1, defaultUsers.length, defaultUsers[0].length).setValues(defaultUsers);
  }

  return 'Khởi tạo thành công 10 sheet CSDL và 6 tài khoản mặc định!';
}

// ============================================================================
// HÀM TIỆN ÍCH CHUNG
// ============================================================================

function getSheetData(sheetName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  return data.slice(1).map((row, idx) => {
    const obj = { _row: idx + 2 };
    headers.forEach((h, i) => {
      let val = row[i];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
      }
      obj[h] = val !== undefined && val !== null ? String(val) : '';
    });
    return obj;
  });
}

function isTrue(val) {
  return String(val || '').trim().toUpperCase() === 'TRUE';
}

function appendAuditLog(user, action, targetSheet, recordId, detail) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.AUDIT_LOG);
  if (!sheet) return;
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const logId = 'LOG-' + new Date().getTime();
  sheet.appendRow([
    logId, now, user.username || 'unknown', user.role || '',
    action, targetSheet, recordId, detail
  ]);
}

function generateNextId(sheetName, prefix, padLength) {
  const rows = getSheetData(sheetName);
  let maxNum = 0;
  rows.forEach(r => {
    const firstKey = Object.keys(r).find(k => k.endsWith('_id'));
    if (firstKey && r[firstKey] && r[firstKey].startsWith(prefix)) {
      const num = parseInt(r[firstKey].replace(prefix, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    }
  });
  return prefix + String(maxNum + 1).padStart(padLength || 2, '0');
}

function checkPermission(user, allowedRoles) {
  if (!user || !user.role) throw new Error('Phiên đăng nhập không hợp lệ.');
  if (user.role === 'ADMIN') return true;
  if (allowedRoles.indexOf(user.role) === -1) {
    throw new Error('Bạn không có quyền thực hiện thao tác này.');
  }
  return true;
}

// ============================================================================
// ĐĂNG NHẬP
// ============================================================================

function apiLogin(username, password) {
  let users = getSheetData(SHEET_NAMES.USERS);
  if (users.length === 0) {
    initDatabase();
    users = getSheetData(SHEET_NAMES.USERS);
  }
  const found = users.find(u =>
    String(u.username || '').trim().toLowerCase() === String(username).trim().toLowerCase() &&
    String(u.password || '').trim() === String(password).trim() &&
    isTrue(u.active)
  );
  if (!found) {
    return { success: false, message: 'Sai tên đăng nhập hoặc mật khẩu!' };
  }

  // Cập nhật last_login
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.USERS);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  sheet.getRange(found._row, 7).setValue(now);

  return {
    success: true,
    user: {
      user_id: found.user_id,
      username: found.username,
      full_name: found.full_name,
      role: found.role
    }
  };
}

// ============================================================================
// PHÂN HỆ 1: QUẢN LÝ XE – TÀI XẾ – HỘ KINH DOANH – BẢO DƯỠNG 6 XE CÔNG TY
// ============================================================================

function apiGetFleetDashboard() {
  return {
    hkds: getSheetData(SHEET_NAMES.HKD),
    vehicles: getSheetData(SHEET_NAMES.XE_TAIXE),
    maintenances: getSheetData(SHEET_NAMES.BAO_DUONG)
  };
}

function apiSaveHKD(user, payload) {
  checkPermission(user, ['FLEET']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.HKD);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const rows = getSheetData(SHEET_NAMES.HKD);

  if (payload.hkd_id) {
    const existing = rows.find(r => r.hkd_id === payload.hkd_id);
    if (!existing) throw new Error('Không tìm thấy Hộ kinh doanh: ' + payload.hkd_id);
    const values = [
      payload.hkd_id, payload.ten_hkd, payload.chu_ho, payload.mst, payload.sdt,
      payload.so_tk, payload.ngan_hang, payload.hinh_thuc_tinh, payload.ty_le_phan_tram,
      payload.trang_thai || 'HoatDong', payload.ghi_chu || '', user.full_name, now
    ];
    sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
    appendAuditLog(user, 'UPDATE', SHEET_NAMES.HKD, payload.hkd_id, 'Cập nhật HKD: ' + payload.ten_hkd);
    return { success: true, id: payload.hkd_id };
  } else {
    const newId = generateNextId(SHEET_NAMES.HKD, 'HKD', 2);
    const values = [
      newId, payload.ten_hkd, payload.chu_ho, payload.mst, payload.sdt,
      payload.so_tk, payload.ngan_hang, payload.hinh_thuc_tinh, payload.ty_le_phan_tram,
      payload.trang_thai || 'HoatDong', payload.ghi_chu || '', user.full_name, now
    ];
    sheet.appendRow(values);
    appendAuditLog(user, 'CREATE', SHEET_NAMES.HKD, newId, 'Thêm mới HKD: ' + payload.ten_hkd);
    return { success: true, id: newId };
  }
}

function apiSaveVehicle(user, payload) {
  checkPermission(user, ['FLEET']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.XE_TAIXE);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const rows = getSheetData(SHEET_NAMES.XE_TAIXE);

  const hkdId = payload.so_huu === 'CONG_TY' ? '' : (payload.hkd_id || '');

  if (payload.xe_id) {
    const existing = rows.find(r => r.xe_id === payload.xe_id);
    if (!existing) throw new Error('Không tìm thấy xe: ' + payload.xe_id);
    const values = [
      payload.xe_id, payload.bien_so, payload.loai_xe, payload.hieu_xe,
      payload.so_huu, hkdId, payload.trang_thai_xe || 'SanSang',
      payload.han_dang_kiem, payload.han_bh_tnds, payload.han_bh_vat_chat, payload.han_phu_hieu,
      payload.ten_tai_xe, payload.sdt_tai_xe, payload.cccd_tai_xe,
      payload.hang_bang_lai, payload.han_bang_lai,
      payload.ghi_chu || '', user.full_name, now
    ];
    sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
    appendAuditLog(user, 'UPDATE', SHEET_NAMES.XE_TAIXE, payload.xe_id, 'Cập nhật xe ' + payload.bien_so);
    return { success: true, id: payload.xe_id };
  } else {
    const newId = generateNextId(SHEET_NAMES.XE_TAIXE, 'XE', 2);
    const values = [
      newId, payload.bien_so, payload.loai_xe, payload.hieu_xe,
      payload.so_huu, hkdId, payload.trang_thai_xe || 'SanSang',
      payload.han_dang_kiem, payload.han_bh_tnds, payload.han_bh_vat_chat, payload.han_phu_hieu,
      payload.ten_tai_xe, payload.sdt_tai_xe, payload.cccd_tai_xe,
      payload.hang_bang_lai, payload.han_bang_lai,
      payload.ghi_chu || '', user.full_name, now
    ];
    sheet.appendRow(values);
    appendAuditLog(user, 'CREATE', SHEET_NAMES.XE_TAIXE, newId, 'Thêm mới xe ' + payload.bien_so);
    return { success: true, id: newId };
  }
}

function apiSaveMaintenance(user, payload) {
  checkPermission(user, ['FLEET']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.BAO_DUONG);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const newId = generateNextId(SHEET_NAMES.BAO_DUONG, 'BD', 3);

  const values = [
    newId, payload.xe_id, payload.bien_so, payload.ngay_thuc_hien, payload.km_hien_tai,
    payload.hang_muc, Number(payload.chi_phi || 0), payload.nha_cung_cap || '',
    payload.ngay_hen_tiep || '', payload.km_hen_tiep || '', payload.co_hoa_don || 'Khong',
    payload.ghi_chu || '', user.full_name, now
  ];
  sheet.appendRow(values);
  appendAuditLog(user, 'CREATE', SHEET_NAMES.BAO_DUONG, newId, 'Ghi nhận bảo dưỡng xe ' + payload.bien_so);
  return { success: true, id: newId };
}

// ============================================================================
// PHÂN HỆ 2: NHẬN BOOKING – ĐIỀU XE – DANH BẠ KHÁCH HÀNG CÔNG NỢ
// ============================================================================

function apiGetBookingModule() {
  return {
    customers: getSheetData(SHEET_NAMES.KHACH_HANG),
    bookings: getSheetData(SHEET_NAMES.BOOKINGS),
    vehicles: getSheetData(SHEET_NAMES.XE_TAIXE),
    hkds: getSheetData(SHEET_NAMES.HKD),
    mailQueue: getSheetData(SHEET_NAMES.MAIL_QUEUE)
  };
}

function apiSaveCustomer(user, payload) {
  checkPermission(user, ['BOOKING', 'INVOICE', 'ACCOUNTANT']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.KHACH_HANG);
  const rows = getSheetData(SHEET_NAMES.KHACH_HANG);

  if (payload.kh_id) {
    const existing = rows.find(r => r.kh_id === payload.kh_id);
    if (!existing) throw new Error('Không tìm thấy khách hàng: ' + payload.kh_id);
    const values = [
      payload.kh_id, payload.ten_khach_hang, payload.ten_cong_ty_hd, payload.mst || '',
      payload.dia_chi_hd || '', payload.email_hd || '', payload.nguoi_lien_he || '',
      payload.sdt || '', payload.chu_ky_cong_no || 'Thang', payload.ghi_chu || ''
    ];
    sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
    appendAuditLog(user, 'UPDATE', SHEET_NAMES.KHACH_HANG, payload.kh_id, 'Cập nhật KH: ' + payload.ten_khach_hang);
    return { success: true, id: payload.kh_id };
  } else {
    const newId = generateNextId(SHEET_NAMES.KHACH_HANG, 'KH', 3);
    const values = [
      newId, payload.ten_khach_hang, payload.ten_cong_ty_hd, payload.mst || '',
      payload.dia_chi_hd || '', payload.email_hd || '', payload.nguoi_lien_he || '',
      payload.sdt || '', payload.chu_ky_cong_no || 'Thang', payload.ghi_chu || ''
    ];
    sheet.appendRow(values);
    appendAuditLog(user, 'CREATE', SHEET_NAMES.KHACH_HANG, newId, 'Thêm mới KH: ' + payload.ten_khach_hang);
    return { success: true, id: newId };
  }
}

function getTodayYYMMDD() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyMMdd');
}

function generateBookingGroupPrefix(rows, yymmdd) {
  const prefix = yymmdd + '-';
  let maxSeq = 0;
  rows.forEach(r => {
    const id = String(r.booking_id || '');
    if (id.startsWith(prefix)) {
      const parts = id.split('-');
      const seq = parseInt(parts[1], 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  });
  return yymmdd + '-' + String(maxSeq + 1).padStart(3, '0');
}

function apiSaveBooking(user, payload) {
  checkPermission(user, ['BOOKING']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.BOOKINGS);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const rows = getSheetData(SHEET_NAMES.BOOKINGS);

  const giaBan = Number(payload.gia_ban_khach || 0);
  const phatSinh = Number(payload.phat_sinh_khach || 0);
  const tongThu = giaBan + phatSinh;
  const giaTraHkd = Number(payload.gia_tra_hkd || 0);
  const chiPhiCty = Number(payload.chi_phi_chuyen_xe_cty || 0);

  if (payload.booking_id) {
    const existing = rows.find(r => r.booking_id === payload.booking_id);
    if (!existing) throw new Error('Không tìm thấy Booking: ' + payload.booking_id);
    if (isTrue(existing.is_locked) && user.role !== 'ADMIN') {
      throw new Error('Booking này đã bị khóa do Kế toán/Hóa đơn đã chốt. Chỉ Admin mới có thể mở khóa!');
    }

    const values = [
      payload.booking_id, existing.ngay_tao || todayStr, payload.code_chuyen || '',
      payload.kh_id, payload.ten_khach, payload.loai_xe_yeu_cau,
      payload.ngay_di, payload.gio_don || '', payload.ngay_ve || payload.ngay_di,
      payload.lo_trinh, payload.diem_don || '', payload.diem_tra || '', payload.guide || '',
      payload.xe_id || '', payload.bien_so || '', payload.so_huu || '',
      payload.hkd_id || '', payload.ten_tai_xe || '', payload.sdt_tai_xe || '',
      giaBan, phatSinh, tongThu, giaTraHkd, chiPhiCty,
      payload.trang_thai_chuyen || (payload.xe_id ? 'DaDieuXe' : 'Moi'),
      existing.trang_thai_hd || 'ChuaXuat', existing.hoa_don_id || '',
      existing.trang_thai_kt || 'ChuaChot', existing.is_locked || 'FALSE',
      payload.ghi_chu || '', user.full_name, now
    ];
    sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
    appendAuditLog(user, 'UPDATE', SHEET_NAMES.BOOKINGS, payload.booking_id, 'Cập nhật Booking ' + payload.booking_id);
    return { success: true, id: payload.booking_id };
  } else {
    // Sinh STT chuẩn: yymmdd-NNN-d/T
    let newId = payload.preset_booking_id || '';
    if (!newId && payload.append_to_group) {
      const grpPrefix = payload.append_to_group + '-';
      const siblings = rows.filter(r => String(r.booking_id || '').startsWith(grpPrefix));
      const newTotal = siblings.length + 1;
      siblings.forEach((sib, idx) => {
        const updatedId = payload.append_to_group + '-' + (idx + 1) + '/' + newTotal;
        sheet.getRange(sib._row, 1).setValue(updatedId);
      });
      newId = payload.append_to_group + '-' + newTotal + '/' + newTotal;
    }
    if (!newId) {
      const grp = generateBookingGroupPrefix(rows, getTodayYYMMDD());
      newId = grp + '-1/1';
    }
    const trangThai = payload.trang_thai_chuyen || (payload.xe_id ? 'DaDieuXe' : 'Moi');

    const values = [
      newId, todayStr, payload.code_chuyen || '',
      payload.kh_id, payload.ten_khach, payload.loai_xe_yeu_cau,
      payload.ngay_di, payload.gio_don || '', payload.ngay_ve || payload.ngay_di,
      payload.lo_trinh, payload.diem_don || '', payload.diem_tra || '', payload.guide || '',
      payload.xe_id || '', payload.bien_so || '', payload.so_huu || '',
      payload.hkd_id || '', payload.ten_tai_xe || '', payload.sdt_tai_xe || '',
      giaBan, phatSinh, tongThu, giaTraHkd, chiPhiCty,
      trangThai, 'ChuaXuat', '', 'ChuaChot', 'FALSE',
      payload.ghi_chu || '', user.full_name, now
    ];
    sheet.appendRow(values);
    appendAuditLog(user, 'CREATE', SHEET_NAMES.BOOKINGS, newId, 'Tạo Booking ' + newId + ' - ' + payload.ten_khach);
    return { success: true, id: newId };
  }
}

function apiToggleBookingLock(user, bookingId, lockState) {
  checkPermission(user, ['ADMIN']); // Chỉ Admin mới được mở khóa/khóa thủ công
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.BOOKINGS);
  const rows = getSheetData(SHEET_NAMES.BOOKINGS);
  const existing = rows.find(r => r.booking_id === bookingId);
  if (!existing) throw new Error('Không tìm thấy Booking: ' + bookingId);

  const lockVal = lockState ? 'TRUE' : 'FALSE';
  sheet.getRange(existing._row, 29).setValue(lockVal); // Cột 29 = is_locked
  appendAuditLog(user, lockState ? 'LOCK' : 'UNLOCK', SHEET_NAMES.BOOKINGS, bookingId,
    (lockState ? 'Khóa' : 'Mở khóa') + ' Booking ' + bookingId);
  return { success: true, is_locked: lockVal };
}

// ============================================================================
// AI QUÉT GMAIL TỰ ĐỘNG -> TẠO DỰ KIẾN CHỜ BOOKING DUYỆT (0 ĐỒNG - GEMINI FREE)
// ============================================================================

/**
 * Cài Trigger chạy tự động mỗi 5-10 phút hoặc gọi thủ công từ Web App.
 * Cần lưu GEMINI_API_KEY (miễn phí tại aistudio.google.com) trong Script Properties.
 */
function scanGmailBookingsByAI() {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong Script Properties của Apps Script.');
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const qSheet = ss.getSheetByName(SHEET_NAMES.MAIL_QUEUE);
  const existingQueue = getSheetData(SHEET_NAMES.MAIL_QUEUE);
  const processedMsgIds = new Set(existingQueue.map(r => r.gmail_msg_id));
  const customers = getSheetData(SHEET_NAMES.KHACH_HANG);

  // Tìm các email chưa đọc trong 2 ngày gần nhất có liên quan đến đặt xe / booking
  const threads = GmailApp.search('is:unread newer_than:2d (booking OR "đặt xe" OR "thuê xe" OR "lịch xe" OR "đón sân bay")', 0, 10);
  let addedCount = 0;

  threads.forEach(thread => {
    const msgs = thread.getMessages();
    msgs.forEach(msg => {
      const msgId = msg.getId();
      if (processedMsgIds.has(msgId)) return;

      const subject = msg.getSubject() || '';
      const sender = msg.getFrom() || '';
      const body = (msg.getPlainBody() || '').slice(0, 3000);
      const receivedAt = Utilities.formatDate(msg.getDate(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');

      const aiResult = callGeminiExtractBooking(apiKey, subject, sender, body, customers);
      if (aiResult && aiResult.is_booking) {
        const newQId = generateNextId(SHEET_NAMES.MAIL_QUEUE, 'MQ', 3);
        const daysArr = Array.isArray(aiResult.days) && aiResult.days.length > 0 ? aiResult.days : [{
          ngay_di: aiResult.ngay_di || '',
          gio_don: aiResult.gio_don || '',
          lo_trinh: aiResult.lo_trinh || '',
          diem_don: aiResult.diem_don || '',
          diem_tra: aiResult.diem_tra || '',
          gia_ban: Number(aiResult.gia_ban || 0)
        }];
        qSheet.appendRow([
          newQId, msgId, receivedAt, sender, subject,
          aiResult.summary || '', body.slice(0, 500),
          aiResult.code_chuyen || '', aiResult.kh_id || '', aiResult.ten_khach || '', aiResult.loai_xe || '16 chỗ',
          daysArr[0].ngay_di || '', daysArr[daysArr.length - 1].ngay_di || '', daysArr[0].gio_don || '',
          daysArr[0].lo_trinh || '', daysArr[0].diem_don || '', daysArr[0].diem_tra || '', aiResult.guide || '',
          Number(aiResult.gia_ban || 0), aiResult.ghi_chu || '',
          JSON.stringify(daysArr), 'CHO_DUYET', '', '', ''
        ]);
        processedMsgIds.add(msgId);
        addedCount++;
      }
    });
  });

  return { success: true, addedCount: addedCount };
}

function callGeminiExtractBooking(apiKey, subject, sender, body, customers) {
  const custList = customers.map(c => `${c.kh_id}: ${c.ten_khach_hang} (${c.ten_cong_ty_hd})`).join('\n');
  const prompt = `Bạn là trợ lý điều xe du lịch. Hãy đọc email sau và trích xuất thông tin đặt xe dưới dạng JSON thuần (không markdown).
Danh sách khách hàng hiện có:
${custList}

Tiêu đề: ${subject}
Người gửi: ${sender}
Nội dung:
${body}

Trả về JSON đúng cấu trúc (nếu tour nhiều ngày, hãy tách từng ngày vào mảng "days" dùng chung 1 code_chuyen):
{
  "is_booking": true/false,
  "summary": "Tóm tắt ngắn gọn 1-2 câu nội dung yêu cầu đặt xe bằng tiếng Việt",
  "code_chuyen": "Mã code chuyến / code đoàn trong mail (nếu có)",
  "kh_id": "Mã KH khớp trong danh sách trên hoặc rỗng",
  "ten_khach": "Tên Công ty / Khách hàng",
  "loai_xe": "4 chỗ / 7 chỗ / 16 chỗ / 29 chỗ / 45 chỗ",
  "guide": "Tên và SĐT Guide / Hướng dẫn viên (nếu có)",
  "gia_ban": 0,
  "ghi_chu": "Ghi chú thêm nếu có",
  "days": [
    {
      "ngay_di": "yyyy-MM-dd (Ngày đón của ngày này)",
      "gio_don": "HH:mm",
      "lo_trinh": "Lịch trình chi tiết của ngày này",
      "diem_don": "Nơi đón",
      "diem_tra": "Nơi đến",
      "gia_ban": 0
    }
  ]
}`;

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + apiKey;
  const resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }),
    muteHttpExceptions: true
  });

  if (resp.getResponseCode() !== 200) return null;
  const json = JSON.parse(resp.getContentText());
  const text = json.candidates && json.candidates[0] && json.candidates[0].content.parts[0].text;
  return text ? JSON.parse(text) : null;
}

/**
 * Booking duyệt email -> tạo 1 hoặc nhiều dòng Booking (nếu tour nhiều ngày chung 1 Code)
 */
function apiApproveMailBooking(user, queueId, bookingPayloads) {
  checkPermission(user, ['BOOKING']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const qSheet = ss.getSheetByName(SHEET_NAMES.MAIL_QUEUE);
  const rows = getSheetData(SHEET_NAMES.MAIL_QUEUE);
  const item = rows.find(r => r.queue_id === queueId);
  if (!item) throw new Error('Không tìm thấy email chờ duyệt: ' + queueId);
  if (item.status !== 'CHO_DUYET') throw new Error('Email này đã được xử lý trước đó.');

  const list = Array.isArray(bookingPayloads) ? bookingPayloads : [bookingPayloads];
  const existingBookings = getSheetData(SHEET_NAMES.BOOKINGS);
  const groupPrefix = generateBookingGroupPrefix(existingBookings, getTodayYYMMDD());
  const totalDays = list.length;
  const createdIds = list.map((p, idx) => {
    p.preset_booking_id = groupPrefix + '-' + (idx + 1) + '/' + totalDays;
    return apiSaveBooking(user, p).id;
  });
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  qSheet.getRange(item._row, 22, 1, 4).setValues([['DA_DUYET', createdIds.join(', '), user.full_name, now]]);
  appendAuditLog(user, 'APPROVE_MAIL', SHEET_NAMES.MAIL_QUEUE, queueId, 'Duyệt email -> tạo Booking ' + createdIds.join(', '));
  return { success: true, booking_ids: createdIds };
}

function apiRejectMailBooking(user, queueId) {
  checkPermission(user, ['BOOKING']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const qSheet = ss.getSheetByName(SHEET_NAMES.MAIL_QUEUE);
  const rows = getSheetData(SHEET_NAMES.MAIL_QUEUE);
  const item = rows.find(r => r.queue_id === queueId);
  if (!item) throw new Error('Không tìm thấy email: ' + queueId);

  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  qSheet.getRange(item._row, 22, 1, 4).setValues([['TU_CHOI', '', user.full_name, now]]);
  appendAuditLog(user, 'REJECT_MAIL', SHEET_NAMES.MAIL_QUEUE, queueId, 'Bỏ qua email không tạo Booking');
  return { success: true };
}

// ============================================================================
// PHÂN HỆ 3: QUẢN LÝ HÓA ĐƠN ĐẦU RA (XUẤT KHÁCH) & ĐẦU VÀO (HKD / CHI PHÍ)
// ============================================================================

function apiGetInvoiceModule() {
  return {
    invoicesOut: getSheetData(SHEET_NAMES.HD_DAU_RA),
    invoicesIn: getSheetData(SHEET_NAMES.HD_DAU_VAO)
  };
}

/**
 * Lưu Hóa đơn đầu ra (tạo mới hoặc cập nhật).
 * Nếu trạng thái = 'DaXuat' -> tự động đánh dấu DaXuat + gán hoa_don_id + KHÓA (is_locked=TRUE) các Booking liên quan!
 */
function apiSaveInvoiceOut(user, payload) {
  checkPermission(user, ['INVOICE']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.HD_DAU_RA);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const rows = getSheetData(SHEET_NAMES.HD_DAU_RA);

  const tienTruocVat = Number(payload.tien_truoc_vat || 0);
  const thueSuat = Number(payload.thue_suat || 0);
  const tienVat = Math.round(tienTruocVat * thueSuat / 100);
  const tongCong = tienTruocVat + tienVat;
  const bookingIdsStr = Array.isArray(payload.ds_booking_ids)
    ? payload.ds_booking_ids.join(', ')
    : String(payload.ds_booking_ids || '');
  const trangThai = payload.trang_thai || 'DaXuat';

  let recordId = payload.hd_ra_id;
  if (recordId) {
    const existing = rows.find(r => r.hd_ra_id === recordId);
    if (!existing) throw new Error('Không tìm thấy Hóa đơn đầu ra: ' + recordId);
    const values = [
      recordId, payload.so_hoa_don || '', payload.ngay_xuat || '',
      payload.kh_id || '', payload.ten_cong_ty || '', payload.mst || '',
      bookingIdsStr, tienTruocVat, thueSuat, tienVat, tongCong,
      trangThai, payload.ghi_chu || '', user.full_name, now
    ];
    sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
    appendAuditLog(user, 'UPDATE', SHEET_NAMES.HD_DAU_RA, recordId, 'Cập nhật HĐ đầu ra ' + (payload.so_hoa_don || recordId));
  } else {
    recordId = generateNextId(SHEET_NAMES.HD_DAU_RA, 'HDRA-', 3);
    const values = [
      recordId, payload.so_hoa_don || '', payload.ngay_xuat || '',
      payload.kh_id || '', payload.ten_cong_ty || '', payload.mst || '',
      bookingIdsStr, tienTruocVat, thueSuat, tienVat, tongCong,
      trangThai, payload.ghi_chu || '', user.full_name, now
    ];
    sheet.appendRow(values);
    appendAuditLog(user, 'CREATE', SHEET_NAMES.HD_DAU_RA, recordId, 'Tạo HĐ đầu ra ' + (payload.so_hoa_don || recordId));
  }

  // Đồng bộ trạng thái Hóa đơn & Khóa Booking sang sheet Bookings
  if (bookingIdsStr) {
    const bkSheet = ss.getSheetByName(SHEET_NAMES.BOOKINGS);
    const bkRows = getSheetData(SHEET_NAMES.BOOKINGS);
    const targetIds = new Set(bookingIdsStr.split(',').map(s => s.trim()).filter(Boolean));
    bkRows.forEach(b => {
      if (targetIds.has(b.booking_id)) {
        if (trangThai === 'DaXuat') {
          bkSheet.getRange(b._row, 26).setValue('DaXuat'); // trang_thai_hd
          bkSheet.getRange(b._row, 27).setValue(payload.so_hoa_don || recordId); // hoa_don_id
          bkSheet.getRange(b._row, 29).setValue('TRUE'); // is_locked = TRUE
        } else if (trangThai === 'Huy') {
          bkSheet.getRange(b._row, 26).setValue('ChuaXuat');
          bkSheet.getRange(b._row, 27).setValue('');
        }
      }
    });
  }

  return { success: true, id: recordId };
}

function apiSaveInvoiceIn(user, payload) {
  checkPermission(user, ['INVOICE', 'ACCOUNTANT']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.HD_DAU_VAO);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const rows = getSheetData(SHEET_NAMES.HD_DAU_VAO);

  const tienTruocVat = Number(payload.tien_truoc_vat || 0);
  const tienVat = Number(payload.tien_vat || 0);
  const tongCong = tienTruocVat + tienVat;

  if (payload.hd_vao_id) {
    const existing = rows.find(r => r.hd_vao_id === payload.hd_vao_id);
    if (!existing) throw new Error('Không tìm thấy HĐ đầu vào: ' + payload.hd_vao_id);
    const values = [
      payload.hd_vao_id, payload.so_hoa_don || '', payload.ngay_hd || '',
      payload.loai_chi || 'HKD', payload.doi_tuong_id || '', payload.ten_ncc || '',
      payload.mst_ncc || '', tienTruocVat, tienVat, tongCong,
      payload.ky_doi_chieu || '', payload.ghi_chu || '', user.full_name, now
    ];
    sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
    appendAuditLog(user, 'UPDATE', SHEET_NAMES.HD_DAU_VAO, payload.hd_vao_id, 'Cập nhật HĐ đầu vào ' + payload.so_hoa_don);
    return { success: true, id: payload.hd_vao_id };
  } else {
    const newId = generateNextId(SHEET_NAMES.HD_DAU_VAO, 'HDV-', 3);
    const values = [
      newId, payload.so_hoa_don || '', payload.ngay_hd || '',
      payload.loai_chi || 'HKD', payload.doi_tuong_id || '', payload.ten_ncc || '',
      payload.mst_ncc || '', tienTruocVat, tienVat, tongCong,
      payload.ky_doi_chieu || '', payload.ghi_chu || '', user.full_name, now
    ];
    sheet.appendRow(values);
    appendAuditLog(user, 'CREATE', SHEET_NAMES.HD_DAU_VAO, newId, 'Nhập HĐ đầu vào ' + payload.so_hoa_don);
    return { success: true, id: newId };
  }
}

// ============================================================================
// PHÂN HỆ 4: KẾ TOÁN THU – CHI, CÔNG NỢ KHÁCH HÀNG / HKD & HIỆU QUẢ XE CÔNG TY
// ============================================================================

function apiGetAccountingModule() {
  return {
    cashflows: getSheetData(SHEET_NAMES.THU_CHI)
  };
}

function apiSaveCashflow(user, payload) {
  checkPermission(user, ['ACCOUNTANT']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.THU_CHI);
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const prefix = payload.loai_phieu === 'THU_KHACH' ? 'PT-' : 'PC-';
  const newId = generateNextId(SHEET_NAMES.THU_CHI, prefix, 3);

  const values = [
    newId, payload.ngay_giao_dich || '', payload.loai_phieu || 'THU_KHACH',
    payload.doi_tuong_id || '', payload.ten_doi_tuong || '',
    payload.hinh_thuc || 'ChuyenKhoan', Number(payload.so_tien || 0),
    payload.tham_chieu_id || '', payload.noi_dung || '',
    user.full_name, now
  ];
  sheet.appendRow(values);
  appendAuditLog(user, 'CREATE', SHEET_NAMES.THU_CHI, newId,
    `${payload.loai_phieu} ${payload.ten_doi_tuong}: ${payload.so_tien}đ`);
  return { success: true, id: newId };
}

/**
 * Kế toán chốt chuyến -> đánh dấu trang_thai_kt = 'DaChot' và KHÓA Booking (is_locked = TRUE)
 */
function apiFinalizeBookingAccounting(user, bookingId) {
  checkPermission(user, ['ACCOUNTANT']);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.BOOKINGS);
  const rows = getSheetData(SHEET_NAMES.BOOKINGS);
  const existing = rows.find(r => r.booking_id === bookingId);
  if (!existing) throw new Error('Không tìm thấy chuyến: ' + bookingId);

  sheet.getRange(existing._row, 28).setValue('DaChot'); // trang_thai_kt
  sheet.getRange(existing._row, 29).setValue('TRUE');   // is_locked
  appendAuditLog(user, 'FINALIZE_KT', SHEET_NAMES.BOOKINGS, bookingId, 'Kế toán chốt & khóa chuyến ' + bookingId);
  return { success: true };
}



