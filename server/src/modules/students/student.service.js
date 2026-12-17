import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { ApiError } from '../../utils/ApiError.js';
import { generateNextDocumentNumber } from '../../utils/documentSequence.js';
import { assertAcademicYearWritable, ensureCurrentAcademicYear } from '../academic-years/academicYear.service.js';
import { deleteCloudinaryImage } from '../../services/cloudinary.service.js';
import { ensureFeeCharge } from '../fees/fee-creation.service.js';
import { memoryCache } from '../../utils/cache.js';
import { parseDateOnlyToUtc } from '../../utils/dateUtils.js';
import { processHostelExitForStudent } from '../hostel/hostel.service.js';
import { isSubscriptionExpired } from '../../utils/subscriptionUtils.js';

/**
 * Generic helper to determine if a student is operationally active.
 * Used across operational modules (Fee Generation, Attendance, Exam Registration, ID Card, etc.).
 *
 * @param {Object} student - Student record containing status
 * @returns {boolean} True if student.status === 'ACTIVE'
 */
export const isStudentOperationallyActive = (student) => {
  if (!student) return false;
  return student.status === 'ACTIVE';
};

/**
 * Safely parses a roll number string or integer into a database-compatible integer or null.
 * @param {string|number|null} rollNumber 
 * @returns {number|null}
 */
const parseRollNo = (rollNumber) => {
  if (rollNumber === null || rollNumber === undefined || rollNumber === '') {
    return null;
  }
  const parsed = parseInt(String(rollNumber).trim(), 10);
  return isNaN(parsed) ? null : parsed;
};

/**
 * Reusable helper validating tenant ownership, locked status of academic year,
 * active class/medium/section/stream, and Class.hasStream logic.
 */
const validateEnrollmentConfiguration = async ({
  schoolId,
  academicYearId,
  classId,
  sectionId = null,
  mediumId,
  streamId = null,
  requireWritableYear = true,
  tx = prisma,
}) => {
  // 1. Academic Year Validation
  const academicYear = await tx.academicYear.findUnique({
    where: { id: academicYearId },
  });

  if (!academicYear || academicYear.schoolId !== schoolId) {
    throw ApiError.notFound('Academic year not found for this school');
  }

  if (requireWritableYear && academicYear.isLocked) {
    throw ApiError.forbidden('This academic year is locked and historical data cannot be modified');
  }

  // 2. Class Validation
  const cls = await tx.class.findUnique({
    where: { id: classId },
  });

  if (!cls || cls.schoolId !== schoolId) {
    throw ApiError.notFound('Class not found for this school');
  }

  if (!cls.isActive) {
    throw ApiError.badRequest(`Class '${cls.name}' is inactive`);
  }

  // 3. Medium Validation
  const medium = await tx.medium.findUnique({
    where: { id: mediumId },
  });

  if (!medium || medium.schoolId !== schoolId) {
    throw ApiError.notFound('Medium not found for this school');
  }

  if (!medium.isActive) {
    throw ApiError.badRequest(`Medium '${medium.name}' is inactive`);
  }

  // 4. Section Validation (Optional)
  let section = null;
  if (sectionId) {
    section = await tx.section.findUnique({
      where: { id: sectionId },
    });

    if (!section || section.schoolId !== schoolId) {
      throw ApiError.notFound('Section not found for this school');
    }

    if (!section.isActive) {
      throw ApiError.badRequest(`Section '${section.name}' is inactive`);
    }
  }

  // 5. Stream Validation (Conditional based on Class.hasStream)
  let stream = null;
  if (cls.hasStream) {
    if (!streamId) {
      throw ApiError.badRequest(`Stream is required for class '${cls.name}'`);
    }
    stream = await tx.stream.findUnique({
      where: { id: streamId },
    });

    if (!stream || stream.schoolId !== schoolId) {
      throw ApiError.notFound('Stream not found for this school');
    }

    if (!stream.isActive) {
      throw ApiError.badRequest(`Stream '${stream.name}' is inactive`);
    }
  } else {
    if (streamId) {
      throw ApiError.badRequest(`Stream cannot be specified for class '${cls.name}' which does not have streams`);
    }
  }

  return { academicYear, class: cls, medium, section, stream };
};

/**
 * Creates a student and initial academic year enrollment inside an atomic Prisma transaction.
 */
export const createStudent = async (schoolId, data, actorUserId, actorRole) => {
  const rollNoVal = parseRollNo(data.rollNumber ?? data.rollNo);

  const rawOverrides = Array.isArray(data.feeOverrides) ? data.feeOverrides : [];
  if (rawOverrides.length > 0) {
    if (actorRole && actorRole !== 'SCHOOL_ADMIN') {
      throw ApiError.forbidden('You do not have permission to override fee amounts');
    }
  }

  const createdResult = await prisma.$transaction(async (tx) => {
    // 0. Active Subscription Student Limit Check
    const activeSub = await tx.schoolSubscription.findFirst({
      where: { schoolId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      include: {
        plan: {
          select: { maxStudentLimit: true },
        },
      },
    });

    const studentLimit = activeSub?.maxStudentLimitSnapshot ?? activeSub?.plan?.maxStudentLimit ?? null;

    if (activeSub && !isSubscriptionExpired(activeSub.endDate) && studentLimit !== null && studentLimit > 0) {
      const activeCount = await tx.student.count({
        where: { schoolId, status: 'ACTIVE' },
      });

      if (activeCount >= studentLimit) {
        throw ApiError.forbidden(
          `Student limit reached. Your subscription plan '${activeSub.planNameSnapshot}' allows a maximum of ${studentLimit} active students. Current active students: ${activeCount}. Please upgrade your subscription plan.`
        );
      }
    }

    // 1. Validate configuration
    const { academicYear } = await validateEnrollmentConfiguration({
      schoolId,
      academicYearId: data.academicYearId,
      classId: data.classId,
      sectionId: data.sectionId || null,
      mediumId: data.mediumId,
      streamId: data.streamId || null,
      requireWritableYear: true,
      tx,
    });

    // 1b. Admission Date handling & Academic Year back-date validation
    const admissionDateObj = parseDateOnlyToUtc(data.admissionDate) || parseDateOnlyToUtc(new Date());
    const ayStartDate = parseDateOnlyToUtc(academicYear.startDate);

    if (ayStartDate && admissionDateObj < ayStartDate) {
      const formattedStart = ayStartDate.toISOString().split('T')[0];
      throw ApiError.badRequest(`Admission date cannot be earlier than academic year start date (${formattedStart})`);
    }

    // 2. Admission Number Handling
    let admNo;
    if (data.admissionNo && String(data.admissionNo).trim().length > 0) {
      admNo = String(data.admissionNo).trim();
      const existing = await tx.student.findUnique({
        where: {
          schoolId_admissionNo: {
            schoolId,
            admissionNo: admNo,
          },
        },
      });
      if (existing) {
        throw ApiError.conflict(`Admission number '${admNo}' already exists in this school`);
      }
    } else {
      admNo = await generateNextDocumentNumber(tx, {
        schoolId,
        academicYearId: data.academicYearId,
        documentType: 'STUDENT_ADMISSION',
      });
    }

    // 3. Create Student Master Record
    const student = await tx.student.create({
      data: {
        schoolId,
        admissionNo: admNo,
        admissionDate: admissionDateObj,
        name: data.name.trim(),
        guardianName: data.guardianName.trim(),
        phone: data.phone?.trim() || null,
        gender: data.gender?.trim() || null,
        caste: data.caste?.trim() || null,
        address: data.address?.trim() || null,
        photoUrl: data.photoUrl?.trim() || null,
        status: 'ACTIVE',
      },
    });

    // 4. Create Initial Student Enrollment
    const enrollment = await tx.studentEnrollment.create({
      data: {
        schoolId,
        studentId: student.id,
        academicYearId: data.academicYearId,
        classId: data.classId,
        sectionId: data.sectionId || null,
        mediumId: data.mediumId,
        streamId: data.streamId || null,
        rollNo: rollNoVal,
        status: 'ACTIVE',
      },
      include: {
        academicYear: { select: { id: true, name: true, isCurrent: true, isLocked: true } },
        class: { select: { id: true, name: true, hasStream: true } },
        section: { select: { id: true, name: true } },
        medium: { select: { id: true, name: true } },
        stream: { select: { id: true, name: true } },
      },
    });

    // 5. Mandatory Initial Fee Charges Generation (from admission month up to current month)
    let initialChargesCount = 0;
    let initialTotalAmount = 0;

    const MONTH_NAMES = [
      'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
      'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
    ];

    const getFeeMonthsRange = (startDate, endDate) => {
      const months = [];
      const start = new Date(startDate);
      start.setDate(1);
      start.setHours(0, 0, 0, 0);

      const end = new Date(endDate);
      end.setDate(1);
      end.setHours(0, 0, 0, 0);

      const curr = new Date(start);
      while (curr <= end) {
        months.push(MONTH_NAMES[curr.getMonth()]);
        curr.setMonth(curr.getMonth() + 1);
      }
      return months.length > 0 ? months : [MONTH_NAMES[end.getMonth()] || 'JANUARY'];
    };

    const today = new Date();
    const endDateForFees = admissionDateObj > today ? admissionDateObj : today;
    const monthsToGenerate = getFeeMonthsRange(admissionDateObj, endDateForFees);

    const fs = await tx.feeStructure.findFirst({
      where: {
        schoolId,
        academicYearId: data.academicYearId,
        classId: data.classId,
        mediumId: data.mediumId,
        streamId: data.streamId || null,
        isActive: true,
      },
      include: {
        heads: {
          where: { isActive: true },
          include: {
            feeType: true,
          },
        },
      },
    });

    const overrideMap = new Map();
    rawOverrides.forEach((ov) => {
      if (ov.feeTypeId) {
        overrideMap.set(`id_${ov.feeTypeId}`, ov);
      }
      if (ov.title) {
        overrideMap.set(`title_${ov.title.trim().toLowerCase()}`, ov);
      }
    });

    const auditOverrideEvents = [];

    if (fs && fs.heads?.length > 0) {
      for (const h of fs.heads) {
        const attemptedOverride = overrideMap.get(`id_${h.feeTypeId}`) || overrideMap.get(`title_${h.feeType.name.trim().toLowerCase()}`);
        const templateAmount = Number(h.amount);
        const billingRule = h.feeType.billingRule || 'MONTHLY';

        const targetMonths = billingRule === 'ONE_TIME_PER_ACADEMIC_YEAR'
          ? [monthsToGenerate[0]]
          : monthsToGenerate;

        let finalAmount = templateAmount;
        let discountAmount = 0;
        let isOverridden = false;
        let overrideReason = null;

        if (attemptedOverride && attemptedOverride.finalAmount !== undefined && attemptedOverride.finalAmount !== null) {
          const parsedFinal = Number(attemptedOverride.finalAmount);
          if (isNaN(parsedFinal) || parsedFinal < 0) {
            throw ApiError.badRequest(`Override amount for '${h.feeType.name}' cannot be negative`);
          }
          if (parsedFinal > templateAmount) {
            throw ApiError.badRequest('Override amount cannot be greater than the original fee.');
          }

          finalAmount = parsedFinal;
          discountAmount = templateAmount - finalAmount;
          isOverridden = true;
          overrideReason = attemptedOverride.reason ? attemptedOverride.reason.trim() : null;
        }

        for (const targetMonth of targetMonths) {
          const result = await ensureFeeCharge(tx, {
            schoolId,
            academicYearId: data.academicYearId,
            studentId: student.id,
            studentEnrollmentId: enrollment.id,
            student,
            feeTypeId: h.feeTypeId,
            feeStructureId: fs.id,
            month: targetMonth,
            title: h.feeType.name,
            amount: finalAmount,
            originalAmount: templateAmount,
            discountAmount,
            isOverridden,
            overrideReason,
            overriddenById: isOverridden ? (actorUserId || null) : null,
            overriddenAt: isOverridden ? new Date() : null,
            billingRule,
          });

          if (result.status === 'CREATED') {
            initialChargesCount += 1;
            initialTotalAmount += finalAmount;
          }
        }

        if (isOverridden) {
          if (h.feeTypeId) {
            await tx.studentFeeOverride.upsert({
              where: {
                schoolId_studentId_academicYearId_feeTypeId: {
                  schoolId,
                  studentId: student.id,
                  academicYearId: data.academicYearId,
                  feeTypeId: h.feeTypeId,
                },
              },
              update: {
                amount: new Prisma.Decimal(finalAmount),
                isActive: true,
              },
              create: {
                schoolId,
                studentId: student.id,
                academicYearId: data.academicYearId,
                feeTypeId: h.feeTypeId,
                amount: new Prisma.Decimal(finalAmount),
                isActive: true,
              },
            });
          }

          auditOverrideEvents.push({
            schoolId,
            userId: actorUserId,
            action: 'STUDENT_FEE_OVERRIDE_APPLIED',
            entityType: 'StudentFeeOverride',
            entityId: student.id,
            newValues: {
              studentId: student.id,
              feeTypeId: h.feeTypeId,
              feeTitle: h.feeType.name,
              originalAmount: templateAmount,
              overrideAmount: finalAmount,
              discountAmount,
              finalAmount,
              reason: overrideReason,
            },
          });
        }
      }
    }

    // Persist any additional raw overrides that were not part of fee structure heads
    for (const ov of rawOverrides) {
      if (ov.feeTypeId && ov.finalAmount !== undefined && ov.finalAmount !== null) {
        const parsedFinal = Number(ov.finalAmount);
        if (!isNaN(parsedFinal) && parsedFinal >= 0) {
          await tx.studentFeeOverride.upsert({
            where: {
              schoolId_studentId_academicYearId_feeTypeId: {
                schoolId,
                studentId: student.id,
                academicYearId: data.academicYearId,
                feeTypeId: ov.feeTypeId,
              },
            },
            update: {
              amount: new Prisma.Decimal(parsedFinal),
              isActive: true,
            },
            create: {
              schoolId,
              studentId: student.id,
              academicYearId: data.academicYearId,
              feeTypeId: ov.feeTypeId,
              amount: new Prisma.Decimal(parsedFinal),
              isActive: true,
            },
          });
        }
      }
    }

    for (const auditItem of auditOverrideEvents) {
      await tx.auditLog.create({ data: auditItem });
    }

    // 7. Audit Log
    await tx.auditLog.create({
      data: {
        schoolId,
        userId: actorUserId,
        action: 'CREATE_STUDENT',
        entityType: 'Student',
        entityId: student.id,
        newValues: {
          admissionNo: student.admissionNo,
          name: student.name,
          guardianName: student.guardianName,
          classId: data.classId,
          academicYearId: data.academicYearId,
          initialChargesCount,
          initialTotalAmount,
        },
      },
    });

    return {
      ...student,
      enrollment: {
        id: enrollment.id,
        academicYear: enrollment.academicYear,
        class: enrollment.class,
        section: enrollment.section,
        medium: enrollment.medium,
        stream: enrollment.stream,
        rollNumber: enrollment.rollNo,
        status: enrollment.status,
      },
      initialFees: {
        generatedCount: initialChargesCount,
        totalAmount: initialTotalAmount,
      },
    };
  });

  // Invalidate any dashboard / reporting caches for this school
  try {
    memoryCache.invalidatePrefix(`dashboard:${schoolId}`);
  } catch {
    // Non-fatal
  }

  return createdResult;
};

/**
 * List students filtered by Academic Year, with search, pagination, and config filters.
 */
export const listStudents = async (schoolId, query) => {
  let academicYearId = query.academicYearId;

  if (!academicYearId) {
    const currentYear = await ensureCurrentAcademicYear(schoolId);
    academicYearId = currentYear.id;
  }

  // Validate Academic Year ownership
  const academicYear = await prisma.academicYear.findUnique({
    where: { id: academicYearId },
  });

  if (!academicYear || academicYear.schoolId !== schoolId) {
    throw ApiError.notFound('Academic year not found for this school');
  }

  const page = Math.max(1, parseInt(query.page || 1, 10));
  const limit = Math.min(500, Math.max(1, parseInt(query.limit || 20, 10)));
  const skip = (page - 1) * limit;

  const whereClause = {
    schoolId,
    academicYearId,
  };

  if (query.classId) {
    whereClause.classId = query.classId;
  }

  if (query.sectionId === 'null' || query.sectionId === 'none') {
    whereClause.sectionId = null;
  } else if (query.sectionId) {
    whereClause.sectionId = query.sectionId;
  }

  if (query.mediumId) {
    whereClause.mediumId = query.mediumId;
  }

  if (query.streamId) {
    whereClause.streamId = query.streamId;
  }

  const studentWhere = {};
  if (query.status) {
    studentWhere.status = query.status;
  }

  const residenceType = query.residenceType || query.hostelStatus;
  if (residenceType === 'HOSTELLER' || residenceType === 'HOSTEL') {
    studentWhere.activeHostelEnrollments = {
      some: {
        status: 'ACTIVE',
      },
    };
  } else if (residenceType === 'DAY_SCHOLAR') {
    studentWhere.activeHostelEnrollments = {
      none: {
        status: 'ACTIVE',
      },
    };
  }

  if (Object.keys(studentWhere).length > 0) {
    whereClause.student = studentWhere;
  }

  if (query.search && query.search.trim().length > 0) {
    const searchStr = query.search.trim();
    const isNum = !isNaN(parseInt(searchStr, 10));
    const rollNum = isNum ? parseInt(searchStr, 10) : null;

    const searchConditions = [
      {
        student: {
          OR: [
            { name: { contains: searchStr, mode: 'insensitive' } },
            { admissionNo: { contains: searchStr, mode: 'insensitive' } },
            { guardianName: { contains: searchStr, mode: 'insensitive' } },
            { phone: { contains: searchStr, mode: 'insensitive' } },
          ],
        },
      },
      { class: { name: { contains: searchStr, mode: 'insensitive' } } },
      { section: { name: { contains: searchStr, mode: 'insensitive' } } },
    ];

    if (rollNum !== null) {
      searchConditions.push({ rollNo: rollNum });
    }

    whereClause.OR = searchConditions;
  }

  const [total, enrollments] = await Promise.all([
    prisma.studentEnrollment.count({ where: whereClause }),
    prisma.studentEnrollment.findMany({
      where: whereClause,
      skip,
      take: limit,
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      select: {
        id: true,
        rollNo: true,
        status: true,
        academicYear: { select: { id: true, name: true, isCurrent: true, isLocked: true } },
        class: { select: { id: true, name: true, code: true, hasStream: true } },
        section: { select: { id: true, name: true } },
        medium: { select: { id: true, name: true } },
        stream: { select: { id: true, name: true } },
        student: {
          select: {
            id: true,
            admissionNo: true,
            name: true,
            guardianName: true,
            phone: true,
            gender: true,
            caste: true,
            address: true,
            photoUrl: true,
            status: true,
            admissionDate: true,
            createdAt: true,
            activeHostelEnrollments: {
              where: { status: 'ACTIVE' },
              take: 1,
              select: {
                id: true,
                startDate: true,
                hostel: { select: { id: true, name: true } },
                room: { select: { id: true, roomNumber: true } },
                bed: { select: { id: true, bedNumber: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const studentIds = Array.from(new Set(enrollments.map((e) => e.student.id)));

  let pendingFeeMap = new Map();
  if (studentIds.length > 0) {
    const feeAggregates = await prisma.studentFeeCharge.groupBy({
      by: ['studentId'],
      where: {
        schoolId,
        academicYearId,
        studentId: { in: studentIds },
        status: { in: ['UNPAID', 'PARTIAL'] },
      },
      _sum: {
        amount: true,
        paidAmount: true,
      },
    });

    feeAggregates.forEach((agg) => {
      const totalAmount = Number(agg._sum.amount || 0);
      const paidAmount = Number(agg._sum.paidAmount || 0);
      const pendingAmount = Math.max(0, totalAmount - paidAmount);
      pendingFeeMap.set(agg.studentId, pendingAmount);
    });
  }

  const mappedData = enrollments.map((e) => {
    const activeHostel = e.student.activeHostelEnrollments?.[0] || null;
    const pendingFee = pendingFeeMap.get(e.student.id) || 0;
    return {
      id: e.student.id,
      admissionNo: e.student.admissionNo,
      name: e.student.name,
      fatherName: e.student.fatherName || e.student.guardianName,
      guardianName: e.student.guardianName,
      phone: e.student.phone,
      gender: e.student.gender,
      caste: e.student.caste,
      address: e.student.address,
      photoUrl: e.student.photoUrl,
      status: e.student.status,
      admissionDate: e.student.admissionDate,
      pendingFee,
      createdAt: e.student.createdAt,
      hostel: activeHostel
        ? {
          id: activeHostel.id,
          enrolled: true,
          status: 'ACTIVE',
          hostelName: activeHostel.hostel.name,
          roomNumber: activeHostel.room.roomNumber,
          bedNumber: activeHostel.bed.bedNumber,
          startDate: activeHostel.startDate,
        }
        : { enrolled: false },
      enrollment: {
        id: e.id,
        academicYear: e.academicYear,
        class: e.class,
        section: e.section,
        medium: e.medium,
        stream: e.stream,
        rollNumber: e.rollNo,
        status: e.status,
      },
    };
  });

  return {
    data: mappedData,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
};

/**
/**
 * Get detailed student master info, academic enrollment, applicable fee structure, and fee summary.
 */
export const getStudentById = async (schoolId, studentId, targetAcademicYearId = null) => {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    include: {
      activeHostelEnrollments: {
        where: { status: { in: ['ACTIVE', 'EXITED'] } },
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: {
          hostel: { select: { id: true, name: true, type: true } },
          room: { select: { id: true, roomNumber: true, floor: true } },
          bed: { select: { id: true, bedNumber: true } },
        },
      },
      enrollments: {
        orderBy: { academicYear: { startDate: 'desc' } },
        include: {
          academicYear: { select: { id: true, name: true, isCurrent: true, isLocked: true, startDate: true, endDate: true } },
          class: { select: { id: true, name: true, code: true, hasStream: true } },
          section: { select: { id: true, name: true } },
          medium: { select: { id: true, name: true } },
          stream: { select: { id: true, name: true } },
        },
      },
      transferHistories: {
        orderBy: { transferDate: 'asc' },
        take: 1,
        select: { transferDate: true },
      },
    },
  });

  if (!student || student.schoolId !== schoolId) {
    throw ApiError.notFound('Student not found');
  }

  // 1. Resolve selected enrollment based on targetAcademicYearId or current/latest enrollment
  let selectedEnrollment = null;
  if (targetAcademicYearId) {
    selectedEnrollment = student.enrollments.find(
      (e) => e.academicYearId === targetAcademicYearId || e.academicYear?.id === targetAcademicYearId
    );
  }
  if (!selectedEnrollment) {
    selectedEnrollment = student.enrollments.find((e) => e.academicYear?.isCurrent) || student.enrollments[0] || null;
  }

  const selectedYearId = selectedEnrollment?.academicYearId || targetAcademicYearId;

  // 2. Resolve Applicable Fee Structure
  let currentFeeStructure = {
    isConfigured: false,
    hasAcademicStructure: false,
    academicFees: [],
  };

  if (selectedEnrollment && selectedYearId) {
    // Fetch matching fee structure for student's class + medium + stream
    const feeStructure = await prisma.feeStructure.findFirst({
      where: {
        schoolId,
        academicYearId: selectedYearId,
        classId: selectedEnrollment.classId,
        mediumId: selectedEnrollment.mediumId,
        streamId: selectedEnrollment.streamId || null,
        isActive: true,
      },
      include: {
        heads: {
          where: { isActive: true },
          include: {
            feeType: { select: { id: true, name: true, code: true, category: true, billingRule: true } },
          },
          orderBy: { feeType: { order: 'asc' } },
        },
      },
    });

    // Fetch Student Fee Overrides
    const overrides = await prisma.studentFeeOverride.findMany({
      where: {
        schoolId,
        studentId,
        academicYearId: selectedYearId,
        isActive: true,
      },
    });
    const overrideMap = new Map();
    overrides.forEach((o) => overrideMap.set(o.feeTypeId, Number(o.amount)));

    if (feeStructure && feeStructure.heads?.length > 0) {
      const academicFees = [];

      feeStructure.heads.forEach((h) => {
        const category = h.feeType?.category || 'ACADEMIC';
        const overrideAmt = overrideMap.get(h.feeTypeId);
        const amount = overrideAmt !== undefined ? overrideAmt : Number(h.amount);
        const isOverridden = overrideAmt !== undefined;
        const templateAmount = Number(h.amount);
        const discountAmount = isOverridden ? Math.max(0, templateAmount - amount) : 0;

        academicFees.push({
          feeTypeId: h.feeTypeId,
          title: h.feeType.name,
          category,
          billingRule: h.feeType.billingRule || 'MONTHLY',
          amount,
          originalAmount: templateAmount,
          discountAmount,
          isOverridden,
        });
      });

      currentFeeStructure = {
        isConfigured: true,
        hasAcademicStructure: academicFees.length > 0,
        academicFees,
      };
    } else {
      // Fee structure not configured for this class/medium/stream
      currentFeeStructure = {
        isConfigured: false,
        hasAcademicStructure: false,
        academicFees: [],
      };
    }
  }

  // 4. Calculate Dues Summary from actual generated charges and payments
  const chargesAggregate = await prisma.studentFeeCharge.aggregate({
    where: { schoolId, studentId },
    _sum: { amount: true, paidAmount: true, originalAmount: true, discountAmount: true },
  });

  const totalGenerated = Number(chargesAggregate._sum.amount || 0);
  const totalPaid = Number(chargesAggregate._sum.paidAmount || 0);
  const totalOriginal = Number(chargesAggregate._sum.originalAmount || 0) || totalGenerated;
  const totalDiscount = Number(chargesAggregate._sum.discountAmount || 0);
  const totalPending = Math.max(0, totalGenerated - totalPaid);

  const mappedEnrollments = student.enrollments.map((e) => ({
    id: e.id,
    academicYear: e.academicYear,
    class: e.class,
    section: e.section,
    medium: e.medium,
    stream: e.stream,
    rollNumber: e.rollNo,
    status: e.status,
    createdAt: e.createdAt,
  }));

  const activeHostel = student.activeHostelEnrollments?.find((h) => h.status === 'ACTIVE') || null;
  const exitedHostel = !activeHostel ? (student.activeHostelEnrollments?.find((h) => h.status === 'EXITED') || null) : null;

  return {
    id: student.id,
    admissionNo: student.admissionNo,
    admissionDate: student.admissionDate,
    earliestTransferDate: student.transferHistories?.[0]?.transferDate || null,
    name: student.name,
    guardianName: student.guardianName,
    phone: student.phone,
    gender: student.gender,
    caste: student.caste,
    address: student.address,
    photoUrl: student.photoUrl,
    status: student.status,
    hostel: activeHostel
      ? {
        id: activeHostel.id,
        enrolled: true,
        status: 'ACTIVE',
        hostelId: activeHostel.hostelId,
        hostelName: activeHostel.hostel.name,
        hostelType: activeHostel.hostel.type,
        roomNumber: activeHostel.room.roomNumber,
        bedNumber: activeHostel.bed.bedNumber,
        startDate: activeHostel.startDate,
      }
      : exitedHostel
        ? {
          id: exitedHostel.id,
          enrolled: false,
          status: 'EXITED',
          hostelId: exitedHostel.hostelId,
          hostelName: exitedHostel.hostel.name,
          hostelType: exitedHostel.hostel.type,
          roomNumber: exitedHostel.room.roomNumber,
          bedNumber: exitedHostel.bed.bedNumber,
          startDate: exitedHostel.startDate,
          endDate: exitedHostel.endDate,
          exitReason: exitedHostel.exitReason,
        }
        : { enrolled: false, status: 'NONE' },
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,

    academic: selectedEnrollment
      ? {
        id: selectedEnrollment.id,
        academicYear: selectedEnrollment.academicYear,
        class: selectedEnrollment.class,
        section: selectedEnrollment.section,
        medium: selectedEnrollment.medium,
        stream: selectedEnrollment.stream,
        rollNumber: selectedEnrollment.rollNo,
        status: selectedEnrollment.status,
      }
      : null,

    currentFeeStructure,

    feeSummary: {
      original: totalOriginal,
      discount: totalDiscount,
      generated: totalGenerated,
      paid: totalPaid,
      pending: totalPending,
    },

    enrollments: mappedEnrollments,
  };
};


/**
 * Helper to validate business guardrails on student school admission date.
 */
export const validateStudentAdmissionDateConstraints = async (tx, studentId, newAdmissionDate) => {
  if (!newAdmissionDate || isNaN(newAdmissionDate.getTime())) {
    throw ApiError.badRequest('Invalid admission date provided');
  }

  // 0. Guardrail against future date (max date is current date / today)
  const todayUtc = parseDateOnlyToUtc(new Date());
  if (todayUtc && newAdmissionDate > todayUtc) {
    throw ApiError.badRequest('Admission date cannot be a future date');
  }

  // 1. Guardrail against current / active academic year start date (prevent back-dates before academic year start e.g. April)
  const enrollment = await tx.studentEnrollment.findFirst({
    where: { studentId, academicYear: { isCurrent: true } },
    include: { academicYear: true },
  }) || await tx.studentEnrollment.findFirst({
    where: { studentId },
    orderBy: { academicYear: { startDate: 'desc' } },
    include: { academicYear: true },
  });

  if (enrollment?.academicYear?.startDate) {
    const ayStart = parseDateOnlyToUtc(enrollment.academicYear.startDate);
    if (ayStart && newAdmissionDate < ayStart) {
      const formattedStart = ayStart.toISOString().split('T')[0];
      throw ApiError.badRequest(`Admission date cannot be earlier than academic year start date (${formattedStart}) for ${enrollment.academicYear.name}`);
    }
  }

  // 2. Guardrail against mid-session class/medium/stream transfer date
  const earliestTransfer = await tx.studentTransferHistory.findFirst({
    where: { studentId },
    orderBy: { transferDate: 'asc' },
  });
  if (earliestTransfer) {
    const transferDate = parseDateOnlyToUtc(earliestTransfer.transferDate);
    if (transferDate && newAdmissionDate > transferDate) {
      const formattedTransfer = transferDate.toISOString().split('T')[0];
      throw ApiError.badRequest(`Admission date cannot be after the earliest mid-session transfer date (${formattedTransfer})`);
    }
  }
};

/**
 * Dedicated service to update a student's school admission date with business guardrails and audit logging.
 */
export const updateStudentAdmissionDate = async (schoolId, studentId, payload, actorUserId) => {
  const { admissionDate, reason } = payload;
  const newAdmissionDate = parseDateOnlyToUtc(admissionDate);
  if (!newAdmissionDate) {
    throw ApiError.badRequest('Invalid admission date provided');
  }

  return await prisma.$transaction(async (tx) => {
    const student = await tx.student.findUnique({
      where: { id: studentId },
    });

    if (!student || student.schoolId !== schoolId) {
      throw ApiError.notFound('Student not found');
    }

    await validateStudentAdmissionDateConstraints(tx, studentId, newAdmissionDate);

    const oldAdmissionDate = student.admissionDate;

    const updatedStudent = await tx.student.update({
      where: { id: studentId },
      data: {
        admissionDate: newAdmissionDate,
      },
      select: {
        id: true,
        admissionNo: true,
        name: true,
        admissionDate: true,
        status: true,
      },
    });

    if (actorUserId) {
      await tx.auditLog.create({
        data: {
          schoolId,
          userId: actorUserId,
          action: 'UPDATE_STUDENT_ADMISSION_DATE',
          entityType: 'Student',
          entityId: studentId,
          oldValues: { admissionDate: oldAdmissionDate },
          newValues: { admissionDate: newAdmissionDate, reason: reason || 'School admission date update' },
        },
      });
    }

    return updatedStudent;
  });
};

/**
 * Update student master profile information (does NOT update academic enrollment details).
 */
export const updateStudentProfile = async (schoolId, studentId, data, actorUserId) => {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
  });

  if (!student || student.schoolId !== schoolId) {
    throw ApiError.notFound('Student not found');
  }

  const updateData = {};

  if (data.admissionDate !== undefined) {
    if (data.admissionDate === null || data.admissionDate === '') {
      updateData.admissionDate = null;
    } else {
      const parsedDate = parseDateOnlyToUtc(data.admissionDate);
      if (!parsedDate) {
        throw ApiError.badRequest('Invalid admission date provided');
      }
      await validateStudentAdmissionDateConstraints(prisma, studentId, parsedDate);
      updateData.admissionDate = parsedDate;
    }
  }

  if (data.name !== undefined) updateData.name = data.name.trim();
  if (data.guardianName !== undefined) updateData.guardianName = data.guardianName.trim();
  if (data.phone !== undefined) updateData.phone = data.phone ? data.phone.trim() : null;
  if (data.gender !== undefined) updateData.gender = data.gender ? data.gender.trim() : null;
  if (data.caste !== undefined) updateData.caste = data.caste ? data.caste.trim() : null;
  if (data.address !== undefined) updateData.address = data.address ? data.address.trim() : null;
  if (data.photoUrl !== undefined) {
    const newPhotoUrl = data.photoUrl ? data.photoUrl.trim() : null;
    if (student.photoUrl && student.photoUrl !== newPhotoUrl) {
      deleteCloudinaryImage(student.photoUrl).catch((err) => {
        console.warn(`[Cloudinary Warning] Failed to delete previous student photo (${student.photoUrl}):`, err.message);
      });
    }
    updateData.photoUrl = newPhotoUrl;
  }

  if (data.admissionNo !== undefined && data.admissionNo !== null) {
    const trimmedAdm = String(data.admissionNo).trim();
    if (trimmedAdm !== student.admissionNo) {
      const existing = await prisma.student.findUnique({
        where: {
          schoolId_admissionNo: {
            schoolId,
            admissionNo: trimmedAdm,
          },
        },
      });
      if (existing) {
        throw ApiError.conflict(`Admission number '${trimmedAdm}' is already in use`);
      }
      updateData.admissionNo = trimmedAdm;
    }
  }

  // Handle Roll Number updates
  const rollNoInput = data.rollNumber !== undefined ? data.rollNumber : data.rollNo;
  const isRollNoProvided = rollNoInput !== undefined;
  let targetEnrollment = null;
  let rollNoVal = null;

  if (isRollNoProvided) {
    rollNoVal = parseRollNo(rollNoInput);

    // Find the enrollment for the specified academic year, or active/latest enrollment
    targetEnrollment = await prisma.studentEnrollment.findFirst({
      where: {
        schoolId,
        studentId,
        ...(data.academicYearId ? { academicYearId: data.academicYearId } : {}),
      },
      orderBy: [
        { academicYear: { isCurrent: 'desc' } },
        { createdAt: 'desc' },
      ],
      include: {
        academicYear: true,
      },
    });

    if (targetEnrollment) {
      if (targetEnrollment.academicYear?.isLocked) {
        throw ApiError.badRequest(`Cannot update roll number: Academic Year '${targetEnrollment.academicYear?.name || ''}' is locked.`);
      }

      if (rollNoVal !== null && rollNoVal !== targetEnrollment.rollNo) {
        const duplicate = await prisma.studentEnrollment.findFirst({
          where: {
            schoolId,
            academicYearId: targetEnrollment.academicYearId,
            classId: targetEnrollment.classId,
            sectionId: targetEnrollment.sectionId,
            rollNo: rollNoVal,
            id: { not: targetEnrollment.id },
          },
          include: {
            student: { select: { name: true, admissionNo: true } },
          },
        });

        if (duplicate) {
          throw ApiError.conflict(
            `Roll number ${rollNoVal} is already assigned to student ${duplicate.student.name} (${duplicate.student.admissionNo}) in this class & section.`
          );
        }
      }
    } else if (rollNoVal !== null) {
      throw ApiError.badRequest('No enrollment record found to assign roll number');
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const updatedStudent = await tx.student.update({
      where: { id: studentId },
      data: updateData,
    });

    if (isRollNoProvided && targetEnrollment && targetEnrollment.rollNo !== rollNoVal) {
      await tx.studentEnrollment.update({
        where: { id: targetEnrollment.id },
        data: { rollNo: rollNoVal },
      });

      await tx.auditLog.create({
        data: {
          schoolId,
          userId: actorUserId,
          action: 'UPDATE_STUDENT_ENROLLMENT',
          entityType: 'StudentEnrollment',
          entityId: targetEnrollment.id,
          oldValues: { rollNo: targetEnrollment.rollNo },
          newValues: { rollNo: rollNoVal },
        },
      });
    }

    await tx.auditLog.create({
      data: {
        schoolId,
        userId: actorUserId,
        action: 'UPDATE_STUDENT',
        entityType: 'Student',
        entityId: studentId,
        oldValues: {
          name: student.name,
          guardianName: student.guardianName,
          phone: student.phone,
          admissionDate: student.admissionDate,
          ...(isRollNoProvided && targetEnrollment ? { rollNo: targetEnrollment.rollNo } : {}),
        },
        newValues: {
          name: updatedStudent.name,
          guardianName: updatedStudent.guardianName,
          phone: updatedStudent.phone,
          admissionDate: updatedStudent.admissionDate,
          ...(isRollNoProvided && targetEnrollment ? { rollNo: rollNoVal } : {}),
        },
      },
    });

    return updatedStudent;
  });

  return result;
};

/**
 * Updates student master status (ACTIVE, LEFT, GRADUATED, ARCHIVED).
 * When moving to LEFT or GRADUATED, automatically checks whether the student is a
 * Hosteler or Day Scholar and processes hostel exit within the same atomic transaction.
 */
export const updateStudentStatus = async (schoolId, studentId, statusOrPayload, actorUserId) => {
  const status = typeof statusOrPayload === 'string' ? statusOrPayload : statusOrPayload?.status;
  const exitDate = typeof statusOrPayload === 'object' ? statusOrPayload?.exitDate : undefined;
  const reason = typeof statusOrPayload === 'object' ? (statusOrPayload?.reason || statusOrPayload?.exitReason) : undefined;

  const updateResult = await prisma.$transaction(async (tx) => {
    const student = await tx.student.findUnique({
      where: { id: studentId },
    });

    if (!student || student.schoolId !== schoolId) {
      throw ApiError.notFound('Student not found');
    }

    // Active Subscription Student Limit Check on reactivating a student
    if (status === 'ACTIVE' && student.status !== 'ACTIVE') {
      const activeSub = await tx.schoolSubscription.findFirst({
        where: { schoolId, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        include: {
          plan: {
            select: { maxStudentLimit: true },
          },
        },
      });

      const studentLimit = activeSub?.maxStudentLimitSnapshot ?? activeSub?.plan?.maxStudentLimit ?? null;

      if (activeSub && !isSubscriptionExpired(activeSub.endDate) && studentLimit !== null && studentLimit > 0) {
        const activeCount = await tx.student.count({
          where: { schoolId, status: 'ACTIVE' },
        });

        if (activeCount >= studentLimit) {
          throw ApiError.forbidden(
            `Student limit reached. Your subscription plan '${activeSub.planNameSnapshot}' allows a maximum of ${studentLimit} active students. Current active students: ${activeCount}. Please upgrade your subscription plan.`
          );
        }
      }
    }

    // Automatically check and process hostel exit if student is being marked LEFT or GRADUATED
    let hostelExitResult = null;
    if (status === 'LEFT' || status === 'GRADUATED') {
      hostelExitResult = await processHostelExitForStudent(tx, {
        schoolId,
        studentId,
        status,
        exitDate,
        reason,
        actorUserId,
      });
    }

    const updated = await tx.student.update({
      where: { id: studentId },
      data: { status },
    });

    if (status === 'LEFT') {
      await tx.studentEnrollment.updateMany({
        where: { schoolId, studentId, status: 'ACTIVE' },
        data: { status: 'LEFT' },
      });
    } else if (status === 'ACTIVE') {
      await tx.studentEnrollment.updateMany({
        where: { schoolId, studentId, status: 'LEFT' },
        data: { status: 'ACTIVE' },
      });
    }

    await tx.auditLog.create({
      data: {
        schoolId,
        userId: actorUserId,
        action: 'CHANGE_STUDENT_STATUS',
        entityType: 'Student',
        entityId: studentId,
        oldValues: { status: student.status },
        newValues: {
          status,
          hostelExited: hostelExitResult?.isHosteler || false,
        },
      },
    });

    return {
      ...updated,
      hostelExit: hostelExitResult,
    };
  });

  // Invalidate any dashboard / reporting caches for this school
  try {
    memoryCache.invalidatePrefix(`dashboard:${schoolId}`);
  } catch {
    // Non-fatal
  }

  return updateResult;
};

/**
 * Updates an enrollment record for an unlocked academic year.
 */
export const updateEnrollment = async (schoolId, studentId, enrollmentId, data, actorUserId) => {
  const enrollment = await prisma.studentEnrollment.findUnique({
    where: { id: enrollmentId },
  });

  if (!enrollment || enrollment.schoolId !== schoolId || enrollment.studentId !== studentId) {
    throw ApiError.notFound('Student enrollment not found');
  }

  // Validate the configuration against the enrollment's academic year
  await validateEnrollmentConfiguration({
    schoolId,
    academicYearId: enrollment.academicYearId,
    classId: data.classId,
    sectionId: data.sectionId || null,
    mediumId: data.mediumId,
    streamId: data.streamId || null,
    requireWritableYear: true,
  });

  const rollNoVal = parseRollNo(data.rollNumber ?? data.rollNo);

  const updated = await prisma.studentEnrollment.update({
    where: { id: enrollmentId },
    data: {
      classId: data.classId,
      sectionId: data.sectionId || null,
      mediumId: data.mediumId,
      streamId: data.streamId || null,
      rollNo: rollNoVal,
    },
    include: {
      academicYear: { select: { id: true, name: true, isCurrent: true, isLocked: true } },
      class: { select: { id: true, name: true, hasStream: true } },
      section: { select: { id: true, name: true } },
      medium: { select: { id: true, name: true } },
      stream: { select: { id: true, name: true } },
    },
  });

  await prisma.auditLog.create({
    data: {
      schoolId,
      userId: actorUserId,
      action: 'UPDATE_STUDENT_ENROLLMENT',
      entityType: 'StudentEnrollment',
      entityId: enrollmentId,
      oldValues: { classId: enrollment.classId, sectionId: enrollment.sectionId },
      newValues: { classId: updated.classId, sectionId: updated.sectionId },
    },
  });

  return {
    id: updated.id,
    academicYear: updated.academicYear,
    class: updated.class,
    section: updated.section,
    medium: updated.medium,
    stream: updated.stream,
    rollNumber: updated.rollNo,
    status: updated.status,
  };
};

/**
 * Helper to check if a class is Class X (Class 10)
 */
const isClassX = (cls) => {
  if (!cls) return false;
  const name = String(cls.name || '').trim().toUpperCase();
  const code = String(cls.code || '').trim().toUpperCase();
  return name === 'X' || name === '10' || code === 'X' || code === '10';
};

/**
 * Executes an Academic Transition for an individual student (PROMOTE, REPEAT, GRADUATE, LEFT) in an atomic transaction.
 */
export const promoteStudent = async (schoolId, studentId, data, actorUserId) => {
  const action = data.action || (data.resultStatus === 'REPEATED' ? 'REPEAT' : 'PROMOTE');

  const transitionResult = await prisma.$transaction(async (tx) => {
    // 1. Verify student and active status
    const student = await tx.student.findUnique({
      where: { id: studentId },
    });

    if (!student || student.schoolId !== schoolId) {
      throw ApiError.notFound('Student not found for this school');
    }

    if (action === 'PROMOTE' && student.status !== 'ACTIVE') {
      throw ApiError.badRequest(`Student '${student.name}' is not active and cannot be promoted`);
    }

    // 2. Verify source enrollment
    let sourceEnrollment = null;
    if (data.sourceEnrollmentId) {
      sourceEnrollment = await tx.studentEnrollment.findUnique({
        where: { id: data.sourceEnrollmentId },
        include: {
          academicYear: true,
          class: true,
          medium: true,
          section: true,
          stream: true,
        },
      });
    }

    if (!sourceEnrollment || sourceEnrollment.schoolId !== schoolId || sourceEnrollment.studentId !== studentId) {
      // Fallback: try finding active/latest enrollment for this student
      sourceEnrollment = await tx.studentEnrollment.findFirst({
        where: { schoolId, studentId },
        orderBy: { createdAt: 'desc' },
        include: {
          academicYear: true,
          class: true,
          medium: true,
          section: true,
          stream: true,
        },
      });
    }

    if (!sourceEnrollment) {
      throw ApiError.notFound('Source enrollment record not found for this student');
    }

    const sourceClass = sourceEnrollment.class;

    // 3. Determine if a next active class exists based on Class.order
    const nextClass = await tx.class.findFirst({
      where: {
        schoolId,
        isActive: true,
        order: { gt: sourceClass.order },
      },
      orderBy: { order: 'asc' },
    });

    const hasNextClass = Boolean(nextClass);

    // 4. Handle Actions according to Business Rules

    // --- Action: PROMOTE ---
    if (action === 'PROMOTE') {
      const targetClassId = data.targetClassId || data.classId;
      const targetMediumId = data.targetMediumId || data.mediumId || sourceEnrollment.mediumId;
      const targetSectionId = data.targetSectionId !== undefined ? data.targetSectionId : (data.sectionId !== undefined ? data.sectionId : sourceEnrollment.sectionId);
      const targetStreamId = data.targetStreamId !== undefined ? data.targetStreamId : (data.streamId !== undefined ? data.streamId : null);
      const rollNoVal = parseRollNo(data.rollNumber ?? data.rollNo);

      if (!targetClassId) {
        throw ApiError.badRequest('Target class is required for individual promotion');
      }

      // Check target class configuration
      const targetClass = await tx.class.findUnique({ where: { id: targetClassId } });
      if (!targetClass || targetClass.schoolId !== schoolId || !targetClass.isActive) {
        throw ApiError.notFound('Target class not found or inactive');
      }

      // Validate Stream requirement for Class X -> XI or any stream-enabled target class
      let finalStreamId = null;
      if (targetClass.hasStream) {
        if (!targetStreamId) {
          throw ApiError.badRequest(`Target stream is required for class '${targetClass.name}'`);
        }
        const stream = await tx.stream.findUnique({ where: { id: targetStreamId } });
        if (!stream || stream.schoolId !== schoolId || !stream.isActive) {
          throw ApiError.notFound('Target stream not found or inactive');
        }
        finalStreamId = targetStreamId;
      }

      // Validate target configuration
      await validateEnrollmentConfiguration({
        schoolId,
        academicYearId: data.targetAcademicYearId,
        classId: targetClassId,
        sectionId: targetSectionId || null,
        mediumId: targetMediumId,
        streamId: finalStreamId,
        requireWritableYear: true,
        tx,
      });

      if (sourceEnrollment.academicYearId === data.targetAcademicYearId) {
        throw ApiError.badRequest('Target academic year must be different from source academic year');
      }

      // Check duplicate enrollment in target year
      const existingTargetEnrollment = await tx.studentEnrollment.findUnique({
        where: {
          schoolId_academicYearId_studentId: {
            schoolId,
            academicYearId: data.targetAcademicYearId,
            studentId,
          },
        },
      });

      if (existingTargetEnrollment) {
        throw ApiError.conflict('This student already has an enrollment for the target academic year.');
      }

      // Create target enrollment
      const targetEnrollment = await tx.studentEnrollment.create({
        data: {
          schoolId,
          studentId,
          academicYearId: data.targetAcademicYearId,
          classId: targetClassId,
          sectionId: targetSectionId || null,
          mediumId: targetMediumId,
          streamId: finalStreamId,
          rollNo: rollNoVal,
          status: 'ACTIVE',
        },
        include: {
          academicYear: { select: { id: true, name: true } },
          class: { select: { id: true, name: true } },
          section: { select: { id: true, name: true } },
          medium: { select: { id: true, name: true } },
          stream: { select: { id: true, name: true } },
        },
      });

      // Update source enrollment status to PROMOTED
      await tx.studentEnrollment.update({
        where: { id: sourceEnrollment.id },
        data: { status: 'PROMOTED' },
      });

      // Ensure student master status remains ACTIVE
      if (student.status !== 'ACTIVE') {
        await tx.student.update({
          where: { id: studentId },
          data: { status: 'ACTIVE' },
        });
      }

      // Audit log
      await tx.auditLog.create({
        data: {
          schoolId,
          userId: actorUserId,
          action: 'PROMOTION_INDIVIDUAL',
          entityType: 'StudentEnrollment',
          entityId: targetEnrollment.id,
          newValues: {
            studentId,
            studentName: student.name,
            sourceAcademicYearId: sourceEnrollment.academicYearId,
            targetAcademicYearId: data.targetAcademicYearId,
            sourceClassId: sourceEnrollment.classId,
            targetClassId,
            targetMediumId,
            targetSectionId,
            targetStreamId: finalStreamId,
            action: 'PROMOTE',
            resultStatus: 'PROMOTED',
          },
        },
      });

      return {
        success: true,
        message: 'Student promoted successfully',
        targetEnrollment: {
          id: targetEnrollment.id,
          academicYear: targetEnrollment.academicYear,
          class: targetEnrollment.class,
          section: targetEnrollment.section,
          medium: targetEnrollment.medium,
          stream: targetEnrollment.stream,
          rollNumber: targetEnrollment.rollNo,
          status: targetEnrollment.status,
        },
      };
    }

    // --- Action: REPEAT ---
    if (action === 'REPEAT') {
      const targetClassId = data.targetClassId || data.classId || sourceEnrollment.classId;
      const targetMediumId = data.targetMediumId || data.mediumId || sourceEnrollment.mediumId;
      const targetSectionId = data.targetSectionId !== undefined ? data.targetSectionId : (data.sectionId !== undefined ? data.sectionId : sourceEnrollment.sectionId);
      const targetStreamId = data.targetStreamId !== undefined ? data.targetStreamId : (data.streamId !== undefined ? data.streamId : sourceEnrollment.streamId);
      const rollNoVal = parseRollNo(data.rollNumber ?? data.rollNo);

      const targetClass = await tx.class.findUnique({ where: { id: targetClassId } });
      let finalStreamId = null;
      if (targetClass?.hasStream) {
        finalStreamId = targetStreamId || null;
      }

      // Validate target configuration
      await validateEnrollmentConfiguration({
        schoolId,
        academicYearId: data.targetAcademicYearId,
        classId: targetClassId,
        sectionId: targetSectionId || null,
        mediumId: targetMediumId,
        streamId: finalStreamId,
        requireWritableYear: true,
        tx,
      });

      if (sourceEnrollment.academicYearId === data.targetAcademicYearId) {
        throw ApiError.badRequest('Target academic year must be different from source academic year');
      }

      // Check duplicate enrollment in target year
      const existingTargetEnrollment = await tx.studentEnrollment.findUnique({
        where: {
          schoolId_academicYearId_studentId: {
            schoolId,
            academicYearId: data.targetAcademicYearId,
            studentId,
          },
        },
      });

      if (existingTargetEnrollment) {
        throw ApiError.conflict('This student already has an enrollment for the target academic year.');
      }

      // Create target enrollment
      const targetEnrollment = await tx.studentEnrollment.create({
        data: {
          schoolId,
          studentId,
          academicYearId: data.targetAcademicYearId,
          classId: targetClassId,
          sectionId: targetSectionId || null,
          mediumId: targetMediumId,
          streamId: finalStreamId,
          rollNo: rollNoVal,
          status: 'ACTIVE',
        },
        include: {
          academicYear: { select: { id: true, name: true } },
          class: { select: { id: true, name: true } },
          section: { select: { id: true, name: true } },
          medium: { select: { id: true, name: true } },
          stream: { select: { id: true, name: true } },
        },
      });

      // Update source enrollment status to REPEATED
      await tx.studentEnrollment.update({
        where: { id: sourceEnrollment.id },
        data: { status: 'REPEATED' },
      });

      // Ensure student master status is ACTIVE
      if (student.status !== 'ACTIVE') {
        await tx.student.update({
          where: { id: studentId },
          data: { status: 'ACTIVE' },
        });
      }

      // Audit log
      await tx.auditLog.create({
        data: {
          schoolId,
          userId: actorUserId,
          action: 'PROMOTION_INDIVIDUAL',
          entityType: 'StudentEnrollment',
          entityId: targetEnrollment.id,
          newValues: {
            studentId,
            studentName: student.name,
            sourceAcademicYearId: sourceEnrollment.academicYearId,
            targetAcademicYearId: data.targetAcademicYearId,
            action: 'REPEAT',
            resultStatus: 'REPEATED',
          },
        },
      });

      return {
        success: true,
        message: 'Student repeating class record created successfully',
        targetEnrollment: {
          id: targetEnrollment.id,
          academicYear: targetEnrollment.academicYear,
          class: targetEnrollment.class,
          section: targetEnrollment.section,
          medium: targetEnrollment.medium,
          stream: targetEnrollment.stream,
          rollNumber: targetEnrollment.rollNo,
          status: targetEnrollment.status,
        },
      };
    }

    // --- Action: GRADUATE ---
    if (action === 'GRADUATE') {
      if (hasNextClass) {
        throw ApiError.badRequest('Graduation is not allowed because a higher class exists');
      }

      // Check and process hostel exit if student is a hosteler
      const hostelExitResult = await processHostelExitForStudent(tx, {
        schoolId,
        studentId,
        status: 'GRADUATED',
        exitDate: data.exitDate,
        reason: data.reason || data.exitReason,
        actorUserId,
      });

      // Update student status to GRADUATED
      const updatedStudent = await tx.student.update({
        where: { id: studentId },
        data: { status: 'GRADUATED' },
      });

      // Audit log
      await tx.auditLog.create({
        data: {
          schoolId,
          userId: actorUserId,
          action: 'PROMOTION_INDIVIDUAL',
          entityType: 'Student',
          entityId: studentId,
          oldValues: { status: student.status },
          newValues: {
            status: 'GRADUATED',
            action: 'GRADUATE',
            hostelExited: hostelExitResult?.isHosteler || false,
          },
        },
      });

      return {
        success: true,
        message: hostelExitResult?.isHosteler
          ? 'Student marked as GRADUATED and hostel exit processed successfully'
          : 'Student marked as GRADUATED successfully',
        student: updatedStudent,
        hostelExit: hostelExitResult,
      };
    }

    // --- Action: LEFT ---
    if (action === 'LEFT') {
      // Check and process hostel exit if student is a hosteler
      const hostelExitResult = await processHostelExitForStudent(tx, {
        schoolId,
        studentId,
        status: 'LEFT',
        exitDate: data.exitDate,
        reason: data.reason || data.exitReason,
        actorUserId,
      });

      // Update student status to LEFT
      const updatedStudent = await tx.student.update({
        where: { id: studentId },
        data: { status: 'LEFT' },
      });

      // Update student enrollments to LEFT
      await tx.studentEnrollment.updateMany({
        where: { schoolId, studentId, status: 'ACTIVE' },
        data: { status: 'LEFT' },
      });

      // Audit log
      await tx.auditLog.create({
        data: {
          schoolId,
          userId: actorUserId,
          action: 'PROMOTION_INDIVIDUAL',
          entityType: 'Student',
          entityId: studentId,
          oldValues: { status: student.status },
          newValues: {
            status: 'LEFT',
            action: 'LEFT',
            hostelExited: hostelExitResult?.isHosteler || false,
          },
        },
      });

      return {
        success: true,
        message: hostelExitResult?.isHosteler
          ? 'Student marked as LEFT and hostel exit processed successfully'
          : 'Student marked as LEFT successfully',
        student: updatedStudent,
        hostelExit: hostelExitResult,
      };
    }

    throw ApiError.badRequest(`Unsupported transition action '${action}'`);
  });

  // Invalidate any dashboard / reporting caches for this school
  try {
    memoryCache.invalidatePrefix(`dashboard:${schoolId}`);
  } catch {
    // Non-fatal
  }

  return transitionResult;
};

/**
 * Bulk promotes multiple students in an atomic transaction.
 */
export const bulkPromoteStudents = async (schoolId, data, actorUserId) => {
  const { sourceAcademicYearId, targetAcademicYearId, sourceClassId, studentIds, students } = data;

  if (!sourceAcademicYearId || !targetAcademicYearId) {
    throw ApiError.badRequest('Source and target academic year IDs are required');
  }

  if (sourceAcademicYearId === targetAcademicYearId) {
    throw ApiError.badRequest('Target academic year must be different from source academic year');
  }

  return await prisma.$transaction(async (tx) => {
    // 1. Validate target academic year is writable and exists in school
    await assertAcademicYearWritable({ schoolId, academicYearId: targetAcademicYearId });

    // 2. Resolve Source Class if provided
    let sourceClass = null;
    if (sourceClassId) {
      sourceClass = await tx.class.findUnique({
        where: { id: sourceClassId },
      });

      if (!sourceClass || sourceClass.schoolId !== schoolId) {
        throw ApiError.notFound('Source class not found for this school');
      }

      // STRICT RULE 11 & 29: Class X must NOT support bulk promotion
      if (isClassX(sourceClass)) {
        throw ApiError.badRequest('Bulk promotion is not available for Class X. Students must be promoted individually with the target class, medium, stream and section.');
      }
    }

    // 3. Resolve Target Next Class automatically based on Class.order sequence
    let nextClass = null;
    if (sourceClass) {
      nextClass = await tx.class.findFirst({
        where: {
          schoolId,
          isActive: true,
          order: { gt: sourceClass.order },
        },
        orderBy: { order: 'asc' },
      });

      // STRICT RULE 30: Terminal class check
      if (!nextClass) {
        throw ApiError.badRequest('This is the terminal class. Students cannot be promoted to another class.');
      }

      // Re-verify if next class happens to be Class X or if next class is invalid
      if (isClassX(sourceClass)) {
        throw ApiError.badRequest('Bulk promotion is not available for Class X. Students must be promoted individually with the target class, medium, stream and section.');
      }
    }

    // 4. Build list of promotion items to process
    let itemsToProcess = [];

    if (Array.isArray(students) && students.length > 0) {
      itemsToProcess = students;
    } else if (Array.isArray(studentIds) && studentIds.length > 0 && sourceClassId) {
      // Find source enrollments for these student IDs in sourceAcademicYear & sourceClass
      const enrollments = await tx.studentEnrollment.findMany({
        where: {
          schoolId,
          academicYearId: sourceAcademicYearId,
          classId: sourceClassId,
          studentId: { in: studentIds },
        },
        include: {
          student: true,
          class: true,
          medium: true,
          section: true,
          stream: true,
        },
      });

      itemsToProcess = enrollments.map((e) => ({
        studentId: e.studentId,
        sourceEnrollmentId: e.id,
        classId: nextClass ? nextClass.id : null,
        mediumId: e.mediumId,
        sectionId: e.sectionId,
        streamId: nextClass?.hasStream ? e.streamId : null,
        rollNo: e.rollNo,
        action: 'PROMOTE',
      }));
    }

    if (itemsToProcess.length === 0) {
      throw ApiError.badRequest('At least one eligible student must be selected for bulk promotion');
    }

    const results = [];

    for (const item of itemsToProcess) {
      // A. Verify student and ACTIVE status
      const student = await tx.student.findUnique({
        where: { id: item.studentId },
      });

      if (!student || student.schoolId !== schoolId) {
        throw ApiError.badRequest(`Student '${item.studentId}' not found for this school`);
      }

      // REQUIREMENT 6 & 28: Only ACTIVE status eligible for promotion
      if (student.status !== 'ACTIVE') {
        throw ApiError.badRequest(`Student '${student.name}' (${student.admissionNo}) is not active and cannot be promoted`);
      }

      // B. Verify source enrollment
      let sourceEnrollment = null;
      if (item.sourceEnrollmentId) {
        sourceEnrollment = await tx.studentEnrollment.findUnique({
          where: { id: item.sourceEnrollmentId },
          include: { class: true },
        });
      } else {
        sourceEnrollment = await tx.studentEnrollment.findFirst({
          where: {
            schoolId,
            studentId: item.studentId,
            academicYearId: sourceAcademicYearId,
          },
          include: { class: true },
        });
      }

      if (
        !sourceEnrollment ||
        sourceEnrollment.schoolId !== schoolId ||
        sourceEnrollment.studentId !== item.studentId ||
        sourceEnrollment.academicYearId !== sourceAcademicYearId
      ) {
        throw ApiError.badRequest(`Source enrollment not valid for student '${student.name}' (${student.admissionNo})`);
      }

      // Check if source enrollment's class is Class X
      if (isClassX(sourceEnrollment.class)) {
        throw ApiError.badRequest('Bulk promotion is not available for Class X. Students must be promoted individually with the target class, medium, stream and section.');
      }

      // C. Resolve Target Class, Medium, Section, Stream
      let targetClassForStudent = nextClass;
      if (item.classId) {
        targetClassForStudent = await tx.class.findUnique({ where: { id: item.classId } });
      }

      if (!targetClassForStudent || targetClassForStudent.schoolId !== schoolId) {
        throw ApiError.badRequest(`Target class not valid for student '${student.name}'`);
      }

      // Preserve Medium by default (Requirement 8)
      const targetMediumId = item.mediumId || sourceEnrollment.mediumId;
      // Preserve Section by default (Requirement 9)
      const targetSectionId = item.sectionId !== undefined ? item.sectionId : sourceEnrollment.sectionId;
      // Preserve Stream if target class supports stream (Requirement 10)
      let targetStreamId = null;
      if (targetClassForStudent.hasStream) {
        targetStreamId = item.streamId !== undefined ? item.streamId : sourceEnrollment.streamId;
      }

      const rollNoVal = parseRollNo(item.rollNumber ?? item.rollNo);
      const action = item.action || (item.result === 'REPEATED' ? 'REPEAT' : 'PROMOTE');
      const resultStatus = action === 'REPEAT' ? 'REPEATED' : 'PROMOTED';

      // D. Validate configuration
      await validateEnrollmentConfiguration({
        schoolId,
        academicYearId: targetAcademicYearId,
        classId: targetClassForStudent.id,
        sectionId: targetSectionId || null,
        mediumId: targetMediumId,
        streamId: targetStreamId || null,
        requireWritableYear: false,
        tx,
      });

      // E. Check duplicate target enrollment (Requirement 20)
      const existingTargetEnrollment = await tx.studentEnrollment.findUnique({
        where: {
          schoolId_academicYearId_studentId: {
            schoolId,
            academicYearId: targetAcademicYearId,
            studentId: item.studentId,
          },
        },
      });

      if (existingTargetEnrollment) {
        throw ApiError.conflict(`This student already has an enrollment for the target academic year.`);
      }

      // F. Create target enrollment
      const targetEnrollment = await tx.studentEnrollment.create({
        data: {
          schoolId,
          studentId: item.studentId,
          academicYearId: targetAcademicYearId,
          classId: targetClassForStudent.id,
          sectionId: targetSectionId || null,
          mediumId: targetMediumId,
          streamId: targetStreamId || null,
          rollNo: rollNoVal,
          status: 'ACTIVE',
        },
      });

      // G. Update source enrollment status
      await tx.studentEnrollment.update({
        where: { id: sourceEnrollment.id },
        data: { status: resultStatus },
      });

      results.push({
        studentId: item.studentId,
        studentName: student.name,
        admissionNo: student.admissionNo,
        enrollmentId: targetEnrollment.id,
        resultStatus,
        action,
      });
    }

    // 5. Audit log (Requirement 23)
    await tx.auditLog.create({
      data: {
        schoolId,
        userId: actorUserId,
        action: 'PROMOTION_BULK',
        entityType: 'StudentEnrollment',
        newValues: {
          sourceAcademicYearId,
          targetAcademicYearId,
          sourceClassId: sourceClassId || null,
          promotedCount: results.length,
          studentIds: results.map((r) => r.studentId),
        },
      },
    });

    return {
      promotedCount: results.length,
      details: results,
    };
  });
};

// ==========================================
// STUDENT HARD DELETE (INITIAL STAGE ONLY)
// ==========================================
export const deleteStudentHard = async (schoolId, studentId, actorUserId) => {
  return await prisma.$transaction(async (tx) => {
    // 1. Verify Student exists
    const student = await tx.student.findUnique({
      where: { id: studentId },
      include: {
        activeHostelEnrollments: {
          where: { status: 'ACTIVE' },
        },
      },
    });

    if (!student || student.schoolId !== schoolId) {
      throw ApiError.notFound('Student record not found');
    }

    // 2. Financial Safety Guard: Hard deletion is ONLY allowed in initial stage (no paid fee transactions / receipts)
    const paidChargesCount = await tx.studentFeeCharge.count({
      where: {
        studentId,
        OR: [
          { status: 'PAID' },
          { status: 'PARTIAL' },
          { paidAmount: { gt: 0 } },
        ],
      },
    });

    const paymentsCount = await tx.feePayment.count({
      where: {
        studentId,
        status: { not: 'VOID' },
      },
    });

    if (paidChargesCount > 0 || paymentsCount > 0) {
      throw ApiError.badRequest(
        `Cannot hard delete student '${student.name}' (${student.admissionNo}): Financial payment receipts or paid fee transactions exist. Hard deletion is strictly restricted to initial registrations without payment transactions.`
      );
    }

    // 3. Release any active hostel bed
    if (student.activeHostelEnrollments && student.activeHostelEnrollments.length > 0) {
      for (const he of student.activeHostelEnrollments) {
        if (he.bedId) {
          await tx.hostelBed.update({
            where: { id: he.bedId },
            data: { status: 'AVAILABLE' },
          });
        }
      }
    }

    // 4. Cascade delete associated initial stage records
    await tx.studentFeeCharge.deleteMany({ where: { studentId } });
    await tx.studentFeeOverride.deleteMany({ where: { studentId } });
    await tx.hostelEnrollment.deleteMany({ where: { studentId } });
    await tx.studentHostelEnrollment.deleteMany({ where: { studentId } });
    await tx.studentEnrollment.deleteMany({ where: { studentId } });

    // 5. Delete Student record
    await tx.student.delete({ where: { id: studentId } });

    // 6. Delete Cloudinary photo if exists
    if (student.photoUrl) {
      deleteCloudinaryImage(student.photoUrl).catch((err) => {
        console.warn(`[Cloudinary Warning] Failed to delete photo during student hard delete (${student.photoUrl}):`, err.message);
      });
    }

    // 7. Audit log entry
    if (actorUserId) {
      await tx.auditLog.create({
        data: {
          schoolId,
          userId: actorUserId,
          action: 'DELETE_STUDENT_HARD',
          entityType: 'Student',
          entityId: studentId,
          newValues: {
            admissionNo: student.admissionNo,
            name: student.name,
            deletedAt: new Date().toISOString(),
          },
        },
      });
    }

    return {
      success: true,
      message: `Student '${student.name}' (${student.admissionNo}) hard deleted successfully. Admission number released.`,
    };
  });
};

/**
 * Bulk hard deletes multiple students using the exact per-student deleteStudentHard logic.
 * Skips any student with financial transactions or errors and reports per-student results.
 */
export const bulkDeleteStudentsHard = async (schoolId, studentIds, actorUserId) => {
  const uniqueIds = Array.from(new Set(studentIds));
  const studentMetaList = await prisma.student.findMany({
    where: { schoolId, id: { in: uniqueIds } },
    select: { id: true, name: true, admissionNo: true },
  });
  const studentMetaMap = new Map(studentMetaList.map((s) => [s.id, s]));

  const deletedIds = [];
  const failed = [];

  for (const studentId of uniqueIds) {
    try {
      await deleteStudentHard(schoolId, studentId, actorUserId);
      deletedIds.push(studentId);
    } catch (err) {
      const meta = studentMetaMap.get(studentId);
      const rawMsg = err instanceof ApiError ? err.message : 'Unable to delete student';
      const friendlyReason = rawMsg.toLowerCase().includes('financial payment receipts')
        ? 'Fee payments or paid charges exist (mark as Left instead)'
        : rawMsg;

      failed.push({
        studentId,
        name: meta?.name || 'Unknown Student',
        admissionNo: meta?.admissionNo || '',
        error: friendlyReason,
      });
    }
  }

  try {
    memoryCache.invalidatePrefix(`dashboard:${schoolId}`);
  } catch {
    // Non-fatal
  }

  return {
    deletedCount: deletedIds.length,
    failedCount: failed.length,
    deletedIds,
    failed,
  };
};
