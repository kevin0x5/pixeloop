#import <AppKit/AppKit.h>
#import <PDFKit/PDFKit.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3) return 1;
        NSURL *file = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        NSURL *folder = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]] isDirectory:YES];
        PDFDocument *document = [[PDFDocument alloc] initWithURL:file];
        if (!document || [document isLocked]) {
            fputs("PDF 无法打开或需要密码。\n", stderr);
            return 1;
        }
        NSMutableArray *units = [NSMutableArray array];
        for (NSUInteger index = 0; index < MIN(document.pageCount, 80); index++) {
            PDFPage *page = [document pageAtIndex:index];
            if (!page) continue;
            NSString *text = page.string ?: @"";
            if (text.length > 12000) {
                NSRange range = [text rangeOfComposedCharacterSequencesForRange:NSMakeRange(0, 12000)];
                text = [text substringWithRange:range];
            }
            NSMutableDictionary *record = [@{
                @"label": [NSString stringWithFormat:@"第 %lu 页", (unsigned long)index + 1],
                @"text": text
            } mutableCopy];
            if (index < 32) {
                NSRect bounds = [page boundsForBox:kPDFDisplayBoxCropBox];
                CGFloat ratio = 1200 / MAX(1.0, MAX(bounds.size.width, bounds.size.height));
                NSSize size = NSMakeSize(bounds.size.width * ratio, bounds.size.height * ratio);
                NSImage *thumbnail = [page thumbnailOfSize:size forBox:kPDFDisplayBoxCropBox];
                NSData *tiff = thumbnail.TIFFRepresentation;
                NSBitmapImageRep *bitmap = tiff ? [NSBitmapImageRep imageRepWithData:tiff] : nil;
                NSData *jpeg = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG
                    properties:@{NSImageCompressionFactor: @0.9}];
                NSString *name = [NSString stringWithFormat:@"page-%lu.jpg", (unsigned long)index + 1];
                if ([jpeg writeToURL:[folder URLByAppendingPathComponent:name] options:NSDataWritingAtomic error:NULL]) {
                    record[@"page"] = name;
                }
            }
            [units addObject:record];
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:@{@"units":units, @"pageCount":@(document.pageCount)}
            options:0 error:NULL];
        if (!json || fwrite(json.bytes, 1, json.length, stdout) != json.length) return 1;
        return 0;
    }
}
