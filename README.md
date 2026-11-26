# Demo phân loại biển báo giao thông

Demo web dùng CNN và MobileNetV2 để phân loại ảnh biển báo giao thông. Kết quả của hai model hiển thị cạnh nhau, gồm nhãn dự đoán và điểm softmax.

## Cách chạy

Mở terminal trong thư mục repo và chạy máy chủ tệp tĩnh.

```bash
python3 -m http.server 8001 --bind 127.0.0.1
```

Mở [http://127.0.0.1:8001/](http://127.0.0.1:8001/). Chọn hoặc kéo thả 1–5 ảnh JPG, PNG hoặc WebP, tối đa 10 MB mỗi ảnh, rồi bấm **Phân loại ảnh**. Bạn cũng có thể bấm **Dùng ảnh mẫu** để thử nhanh.

Demo dùng HTML, CSS và JavaScript thuần. Hai model và ONNX Runtime Web được kèm sẵn, nên việc dự đoán chạy trong trình duyệt và có thể dùng ngoại tuyến.
